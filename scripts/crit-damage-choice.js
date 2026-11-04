/**
 * Crit Damage Choice
 * Integration with Ready Set Roll for D&D5e (RSR). When RSR's "Roll Damage Manually" option is enabled and
 * an attack is a critical hit, clicking the card's "Damage" button asks the user how to resolve the crit:
 *  - Double Dice:   the default crit behaviour (1d4+2 becomes 2d4+2)
 *  - Double Damage: a normal roll whose result is doubled ((1d4+2) x 2)
 *  - Effect:        a normal roll, plus a chat card announcing the user wants to use an effect
 */

const MODULE_ID = "nyendras-steew-cooker";
const RSR_ID = "ready-set-roll-5e";
const RSR_SHORT = "rsr5e";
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

/**
 * Intercept clicks on RSR's manual Damage button. Registered in the capture phase on the message root
 * so it runs before RSR's own (bubbling) jQuery handler on the button.
 */
async function onDamageButtonClick(message, event) {
	const button = event.target.closest(`[data-action='rsr-damage']`);
	if (!button) return;

	// Re-dispatched click after the user chose: let RSR handle it
	if (button.dataset.nscBypass) {
		delete button.dataset.nscBypass;
		return;
	}

	if (!isFeatureActive()) return;
	if (!message.flags?.[RSR_SHORT]?.isCritical) return;

	const activity = message.getAssociatedActivity?.();
	if (!activity) return;

	event.preventDefault();
	event.stopPropagation();
	event.stopImmediatePropagation();

	const choice = await promptCritChoice(message);
	if (!choice) return;

	setPending(activity.uuid, choice);

	// Stored on the message so the damage section can show which option was picked.
	// RSR persists message.flags when it updates the message with the damage roll.
	message.flags[MODULE_ID] ??= {};
	message.flags[MODULE_ID][FLAG_CHOICE] = choice;

	if (choice === CHOICES.EFFECT) await postEffectCard(message);

	button.dataset.nscBypass = "true";
	button.click();
}

/**
 * Double an evaluated roll's total without rolling extra dice: every additive chunk of the formula gets a
 * "* 2" appended, e.g. "1d4 + 2" becomes "1d4 * 2 + 2 * 2". Keeping the chunks separate preserves dnd5e's
 * per-damage-type aggregation in the tooltip.
 */
function doubleEvaluatedRoll(roll) {
	const { OperatorTerm, NumericTerm } = foundry.dice.terms;
	const makeTimesTwo = () => {
		const op = new OperatorTerm({ operator: "*" });
		const num = new NumericTerm({ number: 2 });
		op._evaluated = true;
		num._evaluated = true;
		return [op, num];
	};

	const terms = [];
	let chunkOpen = false;
	for (const term of roll.terms) {
		const isAdditive = term instanceof OperatorTerm && ["+", "-"].includes(term.operator);
		if (isAdditive) {
			if (chunkOpen) terms.push(...makeTimesTwo());
			chunkOpen = false;
		} else if (!(term instanceof OperatorTerm)) {
			chunkOpen = true;
		}
		terms.push(term);
	}
	if (chunkOpen) terms.push(...makeTimesTwo());

	roll.terms = terms;
	roll.resetFormula();
	roll._total = roll._evaluateTotal();
	roll.options[MODULE_ID] = { doubled: true };
}

/**
 * Before the damage is rolled: Double Damage and Effect use a regular (non-crit) roll.
 */
Hooks.on("dnd5e.preRollDamageV2", (config) => {
	const choice = getPendingFor(config.subject);
	if (!choice || choice === CHOICES.DOUBLE_DICE) return;

	config.isCritical = false;
	for (const roll of config.rolls ?? []) {
		roll.options ??= {};
		roll.options.isCritical = false;
	}
});

/**
 * After the damage is rolled: Double Damage multiplies the result by 2.
 */
Hooks.on("dnd5e.rollDamageV2", (rolls, data) => {
	const choice = getPendingFor(data?.subject);
	if (!choice) return;
	clearPending();

	if (choice !== CHOICES.DOUBLE_DAMAGE) return;
	for (const roll of rolls ?? []) doubleEvaluatedRoll(roll);
});

/**
 * Wire up the interception and label the damage section with the chosen option.
 */
Hooks.on("renderChatMessageHTML", (message, html) => {
	if (message.flags?.[RSR_SHORT]) {
		html.addEventListener("click", (event) => onDamageButtonClick(message, event), { capture: true });
	}

	const choice = message.getFlag(MODULE_ID, FLAG_CHOICE);
	if (!choice || !CHOICE_LABELS[choice]) return;

	// RSR injects its sections asynchronously after render, so wait for the damage section to appear
	const addLabel = () => {
		const section = html.querySelector(".rsr-section-damage");
		if (!section) return false;
		if (section.querySelector(".nsc-crit-choice-label")) return true;
		const label = document.createElement("div");
		label.className = "nsc-crit-choice-label";
		label.innerHTML = `<i class="fas fa-burst"></i> Crit: ${CHOICE_LABELS[choice]}`;
		section.prepend(label);
		return true;
	};
	if (addLabel()) return;
	const observer = new MutationObserver(() => {
		if (addLabel()) observer.disconnect();
	});
	observer.observe(html, { childList: true, subtree: true });
	setTimeout(() => observer.disconnect(), 5000);
});
