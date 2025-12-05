import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { GoogleGenerativeAI, SchemaType, type FunctionDeclarationsTool } from "@google/generative-ai";
import * as readline from "readline";
import 'dotenv/config';

const GOOGLE_API_KEY = process.env.GEMINI_API_KEY

if (!GOOGLE_API_KEY) {
    throw new Error("No Google api key was found");
}

const genAI = new GoogleGenerativeAI(GOOGLE_API_KEY);

const transport = new StdioClientTransport({
    command: "node",
    args: ["dist/server.js"]
});
const client = new Client({ name: "orchestrator", version: "1.0.0" });
await client.connect(transport);

function convertToGeminiFormat(mcpTools: Awaited<ReturnType<typeof client.listTools>>): FunctionDeclarationsTool[] {
    return [{
        functionDeclarations: mcpTools.tools.map(tool => ({
            name: tool.name,
            description: tool.description || "",
            parameters: {
                type: SchemaType.OBJECT,
                properties: Object.fromEntries(
                    Object.entries(tool.inputSchema.properties || {}).map(([key, value]) => [
                        key,
                        { type: SchemaType.STRING, description: (value as any).description || "" }
                    ])
                ),
                required: tool.inputSchema.required || []
            }
        }))
    }];
}

const tools = await client.listTools();
const geminiTools = convertToGeminiFormat(tools);

const model = genAI.getGenerativeModel({
    model: "gemini-2.0-flash",
    tools: geminiTools
});

// Step 1: Start a chat session
const chat = model.startChat();

// Step 2: askWeather function with tool call handling
async function askWeather(userQuery: string): Promise<string> {
    // Send user's question to Gemini
    const result = await chat.sendMessage(userQuery);
    const response = result.response;

    // Get the parts from Gemini's response
    const parts = response.candidates?.[0]?.content?.parts || [];

    // Check each part - is it text or a function call?
    for (const part of parts) {

        // If Gemini returned text directly, return it
        if (part.text) {
            return part.text;
        }

        // If Gemini wants to call a tool...
        if (part.functionCall) {
            const toolName = part.functionCall.name;
            const toolArgs = part.functionCall.args || {};

            console.log(`🔧 Gemini wants to call: ${toolName}`);
            console.log(`   With arguments:`, toolArgs);

            // Execute the tool via MCP
            const toolResult = await client.callTool({
                name: toolName,
                arguments: toolArgs as Record<string, unknown>
            });

            // Extract the text from tool result
            const content = toolResult.content as Array<{ type: string; text?: string }>;
            const toolOutput = content
                .filter((c) => c.type === "text" && c.text)
                .map((c) => c.text!)
                .join("\n");

            console.log(`✅ Tool returned:`, toolOutput);

            // Send tool result back to Gemini
            const followUp = await chat.sendMessage([{
                functionResponse: {
                    name: toolName,
                    response: { result: toolOutput }
                }
            }]);

            // Return Gemini's final answer
            return followUp.response.text();
        }
    }

    return "No response from Gemini";
}

// Step 3: CLI Interface with readline
const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

console.log("🌤️  Weather Assistant Ready!");
console.log("   Ask about the weather in any city.");
console.log("   Type 'exit' to quit.\n");

function prompt() {
    rl.question("You: ", async (input) => {
        const trimmedInput = input.trim();

        if (trimmedInput.toLowerCase() === "exit") {
            console.log("Goodbye! 👋");
            rl.close();
            await client.close();
            process.exit(0);
        }

        if (!trimmedInput) {
            prompt();
            return;
        }

        try {
            const answer = await askWeather(trimmedInput);
            console.log(`\nAssistant: ${answer}\n`);
        } catch (error) {
            console.error(`\nError: ${error}\n`);
        }

        prompt(); // Ask again
    });
}

prompt(); // Start the loop