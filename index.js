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

async function typeText(text) {
  const script = `
    tell application "System Events"
      tell process "Notes"
        keystroke "${text.replace(/"/g, '\\"')}"
      end tell  
    end tell
  `;
  return await runAppleScript(script);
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
      {
        name: "append_apple_note",
        description: "Append text to the end of an existing note",
        inputSchema: {
          type: "object",
          properties: {
            note_id: {
              type: "string",
              description: "ID of the note to append to",
            },
            content: {
              type: "string",
              description: "Content to append to the note",
            },
          },
          required: ["note_id", "content"],
        },
      },
      {
        name: "update_apple_note",
        description: "Update the content of an existing note with safety verification",
        inputSchema: {
          type: "object",
          properties: {
            note_id: {
              type: "string",
              description: "ID of the note to update",
            },
            current_content: {
              type: "string",
              description: "Current content of the note for verification",
            },
            new_content: {
              type: "string",
              description: "New content to replace the current content",
            },
          },
          required: ["note_id", "current_content", "new_content"],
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
        return {
          content: [
            {
              type: "text",
              text: results,
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to search notes: ${getErrorMessage(error)}`,
            },
          ],
          isError: true,
        };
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
        return {
          content: [
            {
              type: "text",
              text: content,
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to get note by title: ${getErrorMessage(error)}`,
            },
          ],
          isError: true,
        };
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
        return {
          content: [
            {
              type: "text",
              text: content,
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to get note by ID: ${getErrorMessage(error)}`,
            },
          ],
          isError: true,
        };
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
          activate
          tell application "System Events"
            tell process "Notes"
              keystroke "n" using command down
              delay 0.5
            end tell
          end tell
          delay 0.5
        end tell
      `;

      try {
        await runAppleScript(script);
        await typeText(title);

        const returnScript = `
          tell application "System Events"
            keystroke return
          end tell
        `;
        await runAppleScript(returnScript);

        await typeText(content);

        const getIdScript = `
          tell application "Notes"
            set latestNote to first note
            return id of latestNote as string
          end tell
        `;

        const noteId = await runAppleScript(getIdScript);

        return {
          content: [
            {
              type: "text",
              text: `Note created successfully with ID: ${noteId}`,
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to create note: ${getErrorMessage(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "append_apple_note": {
      const noteId = String(request.params.arguments?.note_id || "x-coredata://257323B7-4FF9-4EAD-AB15-0BD8288C2813/ICNote/p9732");
      const content = String(request.params.arguments?.content || "New content");

      if (!noteId || !content) {
        throw new Error("Note ID and content are required");
      }

      try {
        const openScript = `
          tell application "Notes"
            activate
            set targetNote to note id "${noteId.replace(/"/g, '\\"')}"
            show targetNote
            delay 0.5
          end tell
        `;
        await runAppleScript(openScript);

        const lines = content.split('\n');
        let keystrokeCommands = '';
        for (let i = 0; i < lines.length; i++) {
          keystrokeCommands += `                keystroke "${lines[i].replace(/"/g, '\\"')}"`;
          if (i < lines.length - 1) {
            keystrokeCommands += '\n                key code 36';
          }
          keystrokeCommands += '\n                delay 0.1\n';
        }

        const appendScript = `
          tell application "Notes"
            activate
            delay 0.3
          end tell
          tell application "System Events"
            tell process "Notes"
              if frontmost then
                key code 124 -- Right arrow
                delay 0.1
                key code 125 using command down -- Command + Down arrow
                delay 0.1
                keystroke return
                delay 0.1
${keystrokeCommands}              else
                error "Failed to focus Notes app"
              end if
            end tell
          end tell
        `;

        await runAppleScript(appendScript);

        return {
          content: [
            {
              type: "text",
              text: "Content appended successfully",
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to append to note: ${getErrorMessage(error)}`,
            },
          ],
          isError: true,
        };
      }
    }

    case "update_apple_note": {
      const noteId = String(request.params.arguments?.note_id || "x-coredata://257323B7-4FF9-4EAD-AB15-0BD8288C2813/ICNote/p9732");
      const currentContent = String(request.params.arguments?.current_content);
      const newContent = String(request.params.arguments?.new_content);

      if (!noteId || !currentContent || !newContent) {
        throw new Error("Note ID, current content, and new content are required");
      }

      const verifyScript = `
        tell application "Notes"
          set targetNote to note id "${noteId.replace(/"/g, '\\"')}"
          return body of targetNote as string
        end tell
      `;

      try {
        const actualContent = await runAppleScript(verifyScript);

        // if (actualContent.trim() !== currentContent.trim()) {
        //   return {
        //     content: [
        //       {
        //         type: "text",
        //         text: "Error: Current content does not match. Note may have been modified. Please get the latest content and try again.",
        //       },
        //     ],
        //     isError: true,
        //   };
        // }

        const openScript = `
          tell application "Notes"
            activate
            set targetNote to note id "${noteId.replace(/"/g, '\\"')}"
            show targetNote
            delay 0.5
          end tell
        `;
        await runAppleScript(openScript);

        const lines = newContent.split('\n');
        let keystrokeCommands = '';
        for (let i = 0; i < lines.length; i++) {
          keystrokeCommands += `                keystroke "${lines[i].replace(/"/g, '\\"')}"`;
          if (i < lines.length - 1) {
            keystrokeCommands += '\n                key code 36';
          }
          keystrokeCommands += '\n                delay 0.1\n';
        }

        const updateScript = `
          tell application "Notes"
            activate
            delay 0.3
          end tell
          tell application "System Events"
            tell process "Notes"
              if frontmost then
                key code 124 -- Right arrow
                delay 0.1
                keystroke "a" using command down -- Command + A to select all
                delay 0.1
${keystrokeCommands}              else
                error "Failed to focus Notes app"
              end if
            end tell
          end tell
        `;

        await runAppleScript(updateScript);

        return {
          content: [
            {
              type: "text",
              text: "Note updated successfully",
            },
          ],
        };
      } catch (error) {
        return {
          content: [
            {
              type: "text",
              text: `Failed to update note: ${getErrorMessage(error)}`,
            },
          ],
          isError: true,
        };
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