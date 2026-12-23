/**
 * Chat Trash Icon
 * Adds a quick delete button to chat messages for GMs
 */

Hooks.on("renderChatMessageHTML", (message, html) => {
  // Wait for settings to be registered
  if (!game.settings.settings.has("nyendras-steew-cooker.enableChatTrashIcon")) return;

  // Only show delete button if enabled and user is GM
  if (!game.settings.get("nyendras-steew-cooker", "enableChatTrashIcon")) return;
  if (!game.user.isGM) return;

  // Find the message header controls
  const messageHeader = html.querySelector(".message-header");
  if (!messageHeader) return;

  // Create the delete button
  const deleteButton = document.createElement("a");
  deleteButton.className = "chat-delete-button";
  deleteButton.title = "Delete Message";
  deleteButton.innerHTML = '<i class="fas fa-trash"></i>';

  // Add click handler to delete without confirmation
  deleteButton.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();

    try {
      await message.delete();
    } catch (error) {
      console.error("Failed to delete chat message:", error);
      ui.notifications.error("Failed to delete message");
    }
  });

  // Insert the delete button inside the message metadata span
  // This places it next to the context menu icon with proper padding
  // Fallback: append to message header if metadata not found
  const messageMetadata = messageHeader.querySelector(".message-metadata");
  (messageMetadata ?? messageHeader).append(deleteButton);
});
