#!/usr/bin/env node

import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import { execFile } from "child_process";
import { promisify } from "util";

const execFileAsync = promisify(execFile);

function getErrorMessage(error) {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return String(error);
}

async function runAppleScript(script) {
  try {
    const { stdout } = await execFileAsync("osascript", ["-e", script]);
    return stdout.trim();
  } catch (error) {
    throw new Error(`AppleScript error: ${getErrorMessage(error)}`);
  }
}

function createSuccessResponse(text) {
  return {
    content: [{ type: "text", text }],
  };
}

function createErrorResponse(message) {
  return {
    content: [{ type: "text", text: message }],
    isError: true,
  };
}

const server = new Server(
  {
    name: "Apple-Notes-Server",
    version: "0.1.0",
  },
  {
    capabilities: {
      tools: {},
    },
  }
);

server.setRequestHandler(ListToolsRequestSchema, async (request) => {
  return {
    tools: [
      {
        name: "find_apple_notes",
        description: "Search for Apple Notes using comma-separated terms (OR search)",
        inputSchema: {
          type: "object",
          properties: {
            search_terms: {
              type: "string",
              description: "Comma-separated list of search terms (OR logic)",
            },
          },
          required: ["search_terms"],
        },
      },
      {
        name: "get_apple_note_by_title",
        description: "Get the content of a specific note by its title",
        inputSchema: {
          type: "object",
          properties: {
            title: {
              type: "string",
              description: "Title of the note to retrieve",
            },
          },
          required: ["title"],
        },
      },
      {
        name: "get_apple_note_by_id",
        description: "Get the content of a specific note by its ID",
        inputSchema: {
          type: "object",
          properties: {
            note_id: {
              type: "string",
              description: "ID of the note to retrieve",
            },
          },
          required: ["note_id"],
        },
      },
      {
        name: "create_apple_note",
        description: "Create a new note in Apple Notes",
        inputSchema: {
          type: "object",
          properties: {
            title: {
              type: "string",
              description: "Title of the new note",
            },
            content: {
              type: "string",
              description: "Content of the new note",
            },
          },
          required: ["title", "content"],
        },
      },
    ],
  };
});

server.setRequestHandler(CallToolRequestSchema, async (request) => {
  switch (request.params.name) {
    case "find_apple_notes": {
      const searchTerms = String(request.params.arguments?.search_terms);

      if (!searchTerms) {
        throw new Error("Search terms are required");
      }

      const terms = searchTerms.split(",").map(term => term.trim());
      const script = `
        tell application "Notes"
          set foundNotes to {}
          set allNotes to notes
          repeat with aNote in allNotes
            set noteBody to body of aNote as string
            set noteName to name of aNote as string
            set searchText to noteBody & " " & noteName
            ${terms.map(term => `
            if searchText contains "${term.replace(/"/g, '\\"')}" then
              set noteInfo to "{\\"id\\":\\"" & (id of aNote as string) & "\\",\\"title\\":\\"" & (name of aNote as string) & "\\",\\"creation_date\\":\\"" & (creation date of aNote as string) & "\\",\\"modification_date\\":\\"" & (modification date of aNote as string) & "\\"}"
              if noteInfo is not in foundNotes then
                set end of foundNotes to noteInfo
              end if
            end if`).join('')}
          end repeat
          return "[" & my joinList(foundNotes, ",") & "]"
        end tell

        on joinList(theList, delimiter)
          set AppleScript's text item delimiters to delimiter
          set theString to theList as string
          set AppleScript's text item delimiters to ""
          return theString
        end joinList
      `;

      try {
        const results = await runAppleScript(script);
        return createSuccessResponse(results);
      } catch (error) {
        return createErrorResponse(`Failed to search notes: ${getErrorMessage(error)}`);
      }
    }

    case "get_apple_note_by_title": {
      const title = String(request.params.arguments?.title);

      if (!title) {
        throw new Error("Note title is required");
      }

      const script = `
        tell application "Notes"
          set targetNote to first note whose name is "${title.replace(/"/g, '\\"')}"
          return body of targetNote as string
        end tell
      `;

      try {
        const content = await runAppleScript(script);
        return createSuccessResponse(content);
      } catch (error) {
        return createErrorResponse(`Failed to get note by title: ${getErrorMessage(error)}`);
      }
    }

    case "get_apple_note_by_id": {
      const noteId = String(request.params.arguments?.note_id);

      if (!noteId) {
        throw new Error("Note ID is required");
      }

      const script = `
        tell application "Notes"
          set targetNote to note id "${noteId.replace(/"/g, '\\"')}"
          return body of targetNote as string
        end tell
      `;

      try {
        const content = await runAppleScript(script);
        return createSuccessResponse(content);
      } catch (error) {
        return createErrorResponse(`Failed to get note by ID: ${getErrorMessage(error)}`);
      }
    }

    case "create_apple_note": {
      const title = String(request.params.arguments?.title);
      const content = String(request.params.arguments?.content);

      if (!title || !content) {
        throw new Error("Note title and content are required");
      }

      const script = `
        tell application "Notes"
          set newNote to make new note with properties {name:${JSON.stringify(title)}, body:${JSON.stringify(content)}}
          return id of newNote as string
        end tell
      `;

      try {
        const noteId = await runAppleScript(script);
        return createSuccessResponse(`Note created successfully with ID: ${noteId}`);
      } catch (error) {
        return createErrorResponse(`Failed to create note: ${getErrorMessage(error)}`);
      }
    }

    default:
      throw new Error("Unknown tool");
  }
});

async function main() {
  try {
    const transport = new StdioServerTransport();
    await server.connect(transport);
  } catch (error) {
    console.error("Server error:", error);
    process.exit(1);
  }
}

main();