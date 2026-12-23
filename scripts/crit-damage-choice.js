/**
 * Crit Damage Choice
 * Integration with RSReforged (RSR). When RSR's "Roll Damage Manually" option is enabled and
 * an attack is a critical hit, clicking the card's "Damage" button asks the user how to resolve the crit:
 *  - Double Dice:   the default crit behaviour (1d4+2 becomes 2d4+2)
 *  - Double Damage: a normal roll whose result is doubled ((1d4+2) x 2)
 *  - Effect:        a normal roll, plus a chat card announcing the user wants to use an effect
 */

import { RSR_ID, isQuickRollCard, keepChatPinned, onRollSection } from "./rsreforged.js";

const MODULE_ID = "nyendras-steew-cooker";
const FLAG_CHOICE = "critChoice";
const FLAG_EFFECT_CARD = "critEffectCard";

const CHOICES = {
	DOUBLE_DICE: "doubleDice",
	DOUBLE_DAMAGE: "doubleDamage",
	EFFECT: "effect"
};

const CHOICE_LABELS = {
	[CHOICES.DOUBLE_DICE]: "Double Dice",
	[CHOICES.DOUBLE_DAMAGE]: "Double Damage",
	[CHOICES.EFFECT]: "Effect"
};

/**
 * The choice waiting to be applied to the next damage roll of a given activity.
 * @type {{activityUuid: string, choice: string, timeout: number}|null}
 */
let pending = null;

function setPending(activityUuid, choice) {
	clearPending();
	// Safety net: never let a stale choice leak into an unrelated roll
	const timeout = setTimeout(() => (pending = null), 30000);
	pending = { activityUuid, choice, timeout };
}

function clearPending() {
	if (pending) clearTimeout(pending.timeout);
	pending = null;
}

function getPendingFor(activity) {
	if (!pending || !activity?.uuid) return null;
	return pending.activityUuid === activity.uuid ? pending.choice : null;
}

function isFeatureActive() {
	if (!game.settings.settings.has(`${MODULE_ID}.critDamageChoice`)) return false;
	if (!game.settings.get(MODULE_ID, "critDamageChoice")) return false;
	if (!game.modules.get(RSR_ID)?.active) return false;
	// RSR "Roll Damage Manually": 0 = Never, 1 = Attacks Only, 2 = Always
	const manualMode = game.settings.settings.has(`${RSR_ID}.manualDamageMode`)
		? game.settings.get(RSR_ID, "manualDamageMode")
		: 0;
	return manualMode > 0;
}

/**
 * Ask the user how they want to resolve the critical hit.
 * @returns {Promise<string|null>} One of CHOICES, or null if the dialog was dismissed.
 */
async function promptCritChoice(message) {
	const itemName = message.getAssociatedItem?.()?.name ?? "";
	try {
		return await foundry.applications.api.DialogV2.wait({
			window: { title: "Critical Hit!", icon: "fas fa-burst" },
			classes: ["nsc-crit-choice-dialog"],
			position: { width: 380 },
			content: `<p class="nsc-crit-choice-text">${itemName ? `<strong>${itemName}</strong> scored` : "You scored"} a critical hit. How do you want to use it?</p>`,
			buttons: [
				{
					action: CHOICES.DOUBLE_DICE,
					label: CHOICE_LABELS[CHOICES.DOUBLE_DICE],
					icon: "fas fa-dice",
					default: true
				},
				{
					action: CHOICES.DOUBLE_DAMAGE,
					label: CHOICE_LABELS[CHOICES.DOUBLE_DAMAGE],
					icon: "fas fa-xmark"
				},
				{
					action: CHOICES.EFFECT,
					label: CHOICE_LABELS[CHOICES.EFFECT],
					icon: "fas fa-wand-sparkles"
				}
			],
			rejectClose: false
		});
	} catch (err) {
		return null;
	}
}

/**
 * Post the "<player> wants to use an effect" card.
 */
async function postEffectCard(message) {
	const actor = message.getAssociatedActor?.();
	const item = message.getAssociatedItem?.();
	const details = [actor?.name, item?.name].filter(Boolean).join(" — ");

	await ChatMessage.create({
		speaker: message.speaker,
		flags: { [MODULE_ID]: { [FLAG_EFFECT_CARD]: true } },
		content: `
			<div class="nsc-crit-effect">
				<p class="nsc-crit-effect-title">
					<i class="fas fa-wand-sparkles"></i>
					<strong>${game.user.name}</strong> wants to use an effect
				</p>
				${details ? `<p class="nsc-crit-effect-details">Critical hit: ${details}</p>` : ""}
			</div>
		`
	});
}

/** Cards that are currently asking the user for a choice. */
const prompting = new Set();

/** Was the last attack made from this card a critical hit? */
function isCriticalCard(message) {
	return message.getAssociatedRolls("attack").at(-1)?.rolls[0]?.isCritical === true;
}

/**
 * Intercept clicks on the card's manual Damage button. RSR's wide button forwards its clicks to dnd5e's own
 * (hidden) button, so that is the one to watch. Registered in the capture phase on the message root so it runs
 * before dnd5e's handler.
 */
async function onDamageButtonClick(message, event) {
	const button = event.target.closest(`button[data-action="rollDamage"]`);
	if (!button) return;

	// Re-dispatched click after the user chose: let dnd5e handle it
	if (button.dataset.nscBypass) {
		delete button.dataset.nscBypass;
		return;
	}

	if (!isFeatureActive() || !isCriticalCard(message)) return;

	const activity = message.getAssociatedActivity();
	if (activity?.type !== "attack") return;

	event.preventDefault();
	event.stopPropagation();
	event.stopImmediatePropagation();

	if (prompting.has(message.id)) return;
	prompting.add(message.id);
	try {
		const choice = await promptCritChoice(message);
		if (!choice) return;

		if (choice === CHOICES.EFFECT) await postEffectCard(message);

		// The card may have been rendered again while the dialog was open
		const target = button.isConnected ? button : document.querySelector(
			`[data-message-id="${message.id}"] button[data-action="rollDamage"][data-index="${button.dataset.index}"]`
		);
		if (!target) return;

		setPending(activity.uuid, choice);
		target.dataset.nscBypass = "true";
		target.click();
	} finally {
		prompting.delete(message.id);
	}
}

/**
 * Double a roll's result without rolling extra dice: every additive chunk of the formula gets a "* 2"
 * appended, e.g. "1d4 + 2" becomes "1d4 * 2 + 2 * 2". Keeping the chunks separate preserves dnd5e's
 * per-damage-type aggregation in the tooltip. The roll must not have been evaluated yet.
 */
function doubleRoll(roll) {
	const { OperatorTerm, NumericTerm } = foundry.dice.terms;
	const timesTwo = () => [new OperatorTerm({ operator: "*" }), new NumericTerm({ number: 2 })];

	const terms = [];
	let chunkOpen = false;
	for (const term of roll.terms) {
		const isAdditive = term instanceof OperatorTerm && ["+", "-"].includes(term.operator);
		if (isAdditive) {
			if (chunkOpen) terms.push(...timesTwo());
			chunkOpen = false;
		} else if (!(term instanceof OperatorTerm)) {
			chunkOpen = true;
		}
		terms.push(term);
	}
	if (chunkOpen) terms.push(...timesTwo());

	roll.terms = terms;
	roll.resetFormula();
}

/**
 * Before the damage is configured: Double Damage and Effect use a regular (non-crit) roll. The choice is
 * stored on the damage message so its section can show which option was picked.
 */
Hooks.on("dnd5e.preRollDamage", (config, dialog, message) => {
	const choice = getPendingFor(config.subject);
	if (!choice) return;
	clearPending();

	config.nscCritChoice = choice;
	foundry.utils.setProperty(message, `data.flags.${MODULE_ID}.${FLAG_CHOICE}`, choice);
	if (choice === CHOICES.DOUBLE_DICE) return;

	config.isCritical = false;
	for (const roll of config.rolls ?? []) {
		roll.options ??= {};
		roll.options.isCritical = false;
	}
});

/**
 * Once configured, but before the dice are rolled and the message is created: Double Damage multiplies the
 * result by 2.
 */
Hooks.on("dnd5e.postDamageRollConfiguration", (rolls, config) => {
	if (config.nscCritChoice !== CHOICES.DOUBLE_DAMAGE) return;
	for (const roll of rolls ?? []) doubleRoll(roll);
});

/**
 * Wire up the interception and label the damage section with the chosen option.
 */
Hooks.on("dnd5e.renderChatMessage", (message, html) => {
	if (!isQuickRollCard(message)) return;
	html.addEventListener("click", (event) => onDamageButtonClick(message, event), { capture: true });

	onRollSection(html, "damage", (section, damageMessage) => {
		const label = CHOICE_LABELS[damageMessage.getFlag(MODULE_ID, FLAG_CHOICE)];
		if (!label) return;
		const element = document.createElement("div");
		element.className = "nsc-crit-choice-label";
		element.innerHTML = `<i class="fas fa-burst"></i> Crit: ${label}`;
		keepChatPinned(section, () => section.prepend(element));
	});
});
