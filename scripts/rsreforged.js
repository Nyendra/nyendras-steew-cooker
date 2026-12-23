/**
 * RSReforged integration helpers
 * RSReforged folds the native dnd5e roll messages of a quick roll (attack, damage, ...) into the item's
 * usage card. Every folded section carries the id of the roll message it represents.
 */

export const RSR_ID = "rsreforged";

/**
 * Is this the usage card of an RSReforged quick roll?
 * @param {ChatMessage} message
 * @returns {boolean}
 */
export function isQuickRollCard(message) {
	return message.type === "usage" && message.flags?.[RSR_ID]?.quickRoll === true;
}

/**
 * Run a callback for each section of a given type that RSReforged adds to a card. Sections are injected
 * asynchronously after the card has rendered, so watch for them for a short while.
 * @param {HTMLElement} html     The rendered chat card.
 * @param {string} type          Section type: "attack" or "damage".
 * @param {(section: HTMLElement, roll: ChatMessage) => void} callback
 */
export function onRollSection(html, type, callback) {
	const seen = new WeakSet();
	const scan = () => {
		for (const section of html.querySelectorAll(`.rsr-card.rsr-section-${type}[data-rsr-message-id]`)) {
			if (seen.has(section)) continue;
			seen.add(section);
			const roll = game.messages.get(section.dataset.rsrMessageId);
			if (roll) callback(section, roll);
		}
	};
	scan();
	const observer = new MutationObserver(scan);
	observer.observe(html, { childList: true, subtree: true });
	setTimeout(() => observer.disconnect(), 5000);
}

/**
 * Change a card's height while keeping a chat log that is scrolled to the bottom at the bottom.
 * @param {HTMLElement} element  An element inside the card.
 * @param {() => void} change
 */
export function keepChatPinned(element, change) {
	const log = [ui.chat, ui.chat?.popout].find((app) => app?.element?.contains(element));
	const pinned = log?.isAtBottom;
	change();
	if (pinned) log.scrollBottom();
}
