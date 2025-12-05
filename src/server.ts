import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import 'dotenv/config';

const API_KEY = process.env.OPENWEATHER_API_KEY;

const server = new McpServer({
    name: "weather-mcp",
    version: "1.0.0"
});

server.registerTool(
    "get-weather",
    {
        description: "Get current weather for a city",
        inputSchema: {
            city: z.string().describe("City name, e.g., 'Delhi' or 'Ranchi'")
        }
    },
    async ({ city }) => {
        if (!API_KEY) {
            return {
                content: [{ type: "text", text: "Error: OPENWEATHER_API_KEY not set" }],
                isError: true
            }
        }
        try {
            const url = `https://api.openweathermap.org/data/2.5/weather?q=${encodeURIComponent(city)}&appid=${API_KEY}&units=metric`;
            const response = await fetch(url);

            if (!response.ok) {
                return {
                    content: [{ type: "text", text: `City ${city} not found. Try a different spelling` }],
                    isError: true
                }
            }

            const data = await response.json();

            const weatherText = `
            Weather in ${data.name}, ${data.sys.country}:
            🌡️ Temperature: ${data.main.temp}°C (feels like ${data.main.feels_like}°C),
            ☁️ Conditions: ${data.weather[0].description}
            💧 Humidity: ${data.main.humidity}%
            💨 Wind: ${data.wind.speed} m/s
            `.trim();

            return {
                content: [{ type: 'text', text: weatherText }]
            }
        } catch (error) {
            return {
                content: [{ type: "text", text: `Failed to fetch weather: ${error}` }],
                isError: true
            }
        }
    }
);

const transport = new StdioServerTransport();
await server.connect(transport);