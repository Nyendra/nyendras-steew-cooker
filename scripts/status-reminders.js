/**
 * Status Reminders
 * When an attack is rolled with targets selected, whisper the GM a short reminder of any statuses on the
 * attacker and/or the targets that affect attacking or defending (D&D 5e 2014 rules).
 */

const MODULE_ID = "nyendras-steew-cooker";

/**
 * Reminder rules. `keys` are status/effect names, normalized (lowercase, alphanumeric only), so "Half Cover"
 * becomes "halfcover". Aliases cover common spell/effect names like "Bless" or "Hunter's Mark".
 * The order here is the order reminders are listed in.
 */
const RULES = [
	// Conditions
	{ label: "Blinded", keys: ["blinded"],
		attacker: "disadvantage on attack rolls",
		defender: "attacks against it have advantage" },
	{ label: "Charmed", keys: ["charmed"],
		attacker: "can't attack the charmer" },
	{ label: "Frightened", keys: ["frightened"],
		attacker: "disadvantage on attack rolls while the source of fear is in sight" },
	{ label: "Incapacitated", keys: ["incapacitated"],
		attacker: "can't take actions or reactions" },
	{ label: "Invisible", keys: ["invisible"],
		attacker: "advantage on attack rolls",
		defender: "attacks against it have disadvantage" },
	{ label: "Paralyzed", keys: ["paralyzed"],
		attacker: "incapacitated, can't take actions or reactions",
		defender: "attacks against it have advantage; hits from within 5 ft are crits" },
	{ label: "Petrified", keys: ["petrified"],
		attacker: "incapacitated, can't take actions or reactions",
		defender: "attacks against it have advantage; resistance to all damage" },
	{ label: "Poisoned", keys: ["poisoned"],
		attacker: "disadvantage on attack rolls" },
	{ label: "Prone", keys: ["prone"],
		attacker: "disadvantage on attack rolls",
		defender: "advantage on attacks from within 5 ft, disadvantage from further away" },
	{ label: "Restrained", keys: ["restrained"],
		attacker: "disadvantage on attack rolls",
		defender: "attacks against it have advantage" },
	{ label: "Stunned", keys: ["stunned"],
		attacker: "incapacitated, can't take actions or reactions",
		defender: "attacks against it have advantage" },
	{ label: "Unconscious", keys: ["unconscious"],
		attacker: "incapacitated, can't take actions or reactions",
		defender: "attacks against it have advantage; hits from within 5 ft are crits" },
	{ label: "Sleeping", keys: ["sleeping", "asleep"],
		attacker: "unconscious, can't take actions or reactions",
		defender: "unconscious: attacks against it have advantage; hits from within 5 ft are crits" },
	{ label: "Exhaustion", keys: ["exhaustion", "exhausted"], minExhaustion: 3,
		attacker: "level 3+: disadvantage on attack rolls" },
	{ label: "Surprised", keys: ["surprised"],
		attacker: "can't move or take actions on its first turn, no reactions until that turn ends" },

	// Combat actions & positioning
	{ label: "Hiding", keys: ["hiding", "hidden"],
		attacker: "advantage on attack rolls (unseen); attacking reveals its position",
		defender: "attacker must guess its location; disadvantage on attacks against it" },
	{ label: "Dodging", keys: ["dodging", "dodge"],
		defender: "attacks against it have disadvantage (if it can see the attacker)" },
	{ label: "Disengage", keys: ["disengage", "disengaging"],
		defender: "its movement doesn't provoke opportunity attacks" },
	{ label: "Half Cover", keys: ["halfcover"],
		defender: "+2 AC" },
	{ label: "Three-Quarters Cover", keys: ["threequarterscover"],
		defender: "+5 AC" },
	{ label: "Total Cover", keys: ["totalcover"],
		defender: "can't be targeted directly" },
	{ label: "Cover", keys: ["cover"],
		defender: "+2 AC (half) or +5 AC (three-quarters)" },
	{ label: "Darkness", keys: ["darkness"],
		attacker: "heavily obscured: effectively blinded without darkvision/devil's sight",
		defender: "heavily obscured: effectively blinded without darkvision/devil's sight" },
	{ label: "Ethereal", keys: ["ethereal"],
		attacker: "can only affect creatures on the Ethereal Plane",
		defender: "can only be attacked from the Ethereal Plane" },

	// Spells & features
	{ label: "Blessed", keys: ["blessed", "bless"],
		attacker: "+1d4 to attack rolls" },
	{ label: "Silvery Barbs", keys: ["silverybarbs"],
		attacker: "advantage on its next attack roll, ability check or saving throw" },
	{ label: "Hasted", keys: ["hasted", "haste"],
		attacker: "extra action: one weapon attack only",
		defender: "+2 AC" },
	{ label: "Slowed", keys: ["slowed", "slow"],
		attacker: "action or bonus action, not both; only one attack per turn",
		defender: "-2 AC" },
	{ label: "Raging", keys: ["raging", "rage"],
		attacker: "advantage on Strength attacks; rage bonus on Strength melee damage",
		defender: "resistance to bludgeoning, piercing and slashing" },
	{ label: "Sanctuary", keys: ["sanctuary"],
		attacker: "attacking ends Sanctuary",
		defender: "attacker must pass a Wis save or choose a new target" },
	{ label: "Turned", keys: ["turned"],
		attacker: "can't take reactions; may only Dash or try to escape" },
	{ label: "Cursed", keys: ["cursed"],
		attacker: "check the curse (e.g. Bestow Curse: disadvantage on attacks vs the caster)",
		defender: "check the curse (e.g. Bestow Curse: caster's hits deal +1d8 necrotic)" },
	{ label: "Hex", keys: ["hex", "hexed"],
		defender: "caster's hits deal +1d6 necrotic" },
	{ label: "Marked", keys: ["marked", "huntersmark"],
		defender: "caster's weapon hits deal +1d6 (Hunter's Mark)" },
	{ label: "Concentrating", keys: ["concentrating", "concentration"],
		defender: "taking damage: Con save DC 10 or half the damage, whichever is higher" }
];

/** Statuses that already imply Incapacitated, so that reminder would only be noise next to them. */
const IMPLIES_INCAPACITATED = new Set(["Paralyzed", "Petrified", "Stunned", "Unconscious", "Sleeping"]);

const normalize = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

function getSetting(key) {
	const full = `${MODULE_ID}.${key}`;
	return game.settings.settings.has(full) ? game.settings.get(MODULE_ID, key) : false;
}

function escapeHTML(s) {
	const div = document.createElement("div");
	div.textContent = s ?? "";
	return div.innerHTML;
}

/**
 * Collect the normalized names of every status and active effect on an actor. Matching is done on names
 * rather than status IDs, since IDs differ between worlds and modules. Status IDs (including ones implied by
 * another condition, e.g. Paralyzed -> Incapacitated) are translated to their names via CONFIG.statusEffects.
 */
function getActorKeys(actor) {
	const keys = new Set();
	for (const id of actor?.statuses ?? []) {
		for (const status of CONFIG.statusEffects.filter((s) => s.id === id)) {
			keys.add(normalize(game.i18n.localize(status.name ?? status.label ?? "")));
		}
	}
	for (const effect of actor?.appliedEffects ?? []) keys.add(normalize(effect.name));
	// Also match names with a trailing level, e.g. "Exhaustion 3"
	for (const k of [...keys]) keys.add(k.replace(/\d+$/, ""));
	keys.delete("");
	return keys;
}

/**
 * Build the reminder lines for one actor in one role ("attacker" or "defender").
 * @returns {{label: string, text: string}[]}
 */
function getReminders(actor, role) {
	if (!actor) return [];
	const keys = getActorKeys(actor);
	const exhaustion = actor.system?.attributes?.exhaustion ?? 0;

	const lines = [];
	for (const rule of RULES) {
		const text = rule[role];
		if (!text) continue;
		if (!rule.keys.some((k) => keys.has(k))) continue;
		if (rule.minExhaustion && exhaustion < rule.minExhaustion) continue;
		lines.push({ label: rule.label, text });
	}

	if (lines.some((l) => IMPLIES_INCAPACITATED.has(l.label))) {
		return lines.filter((l) => l.label !== "Incapacitated");
	}
	return lines;
}

function renderSection(heading, name, lines) {
	return `
		<div class="nsc-sr-section">
			<div class="nsc-sr-heading">${heading} <span class="nsc-sr-name">${escapeHTML(name)}</span></div>
			<ul class="nsc-sr-list">
				${lines.map((l) => `<li><strong>${l.label}:</strong> ${l.text}</li>`).join("")}
			</ul>
		</div>
	`;
}

Hooks.on("dnd5e.rollAttackV2", async (rolls, data) => {
	if (!getSetting("statusReminders")) return;
	const showAttacker = getSetting("statusRemindersAttacker");
	const showDefender = getSetting("statusRemindersDefender");
	if (!showAttacker && !showDefender) return;

	const activity = data?.subject;
	const attacker = activity?.actor;
	if (!attacker) return;

	// Only when the roller has something targeted
	const targets = Array.from(game.user.targets ?? []).filter((t) => t.actor);
	if (!targets.length) return;

	const sections = [];

	if (showAttacker) {
		const lines = getReminders(attacker, "attacker");
		if (lines.length) sections.push(renderSection("Attacker", attacker.name, lines));
	}

	if (showDefender) {
		for (const token of targets) {
			const lines = getReminders(token.actor, "defender");
			if (lines.length) sections.push(renderSection("Defender", token.name ?? token.actor.name, lines));
		}
	}

	if (!sections.length) return;

	await ChatMessage.create({
		speaker: ChatMessage.getSpeaker({ actor: attacker }),
		whisper: ChatMessage.getWhisperRecipients("GM"),
		flags: { [MODULE_ID]: { statusReminder: true } },
		content: `
			<div class="nsc-status-reminder">
				<div class="nsc-sr-title"><i class="fas fa-triangle-exclamation"></i> Status reminder${activity.item?.name ? `: ${escapeHTML(activity.item.name)}` : ""}</div>
				${sections.join("")}
			</div>
		`
	});
});

/**
 * In the module settings, grey out the Attacker/Defender options while the main option is off.
 */
Hooks.on("renderSettingsConfig", (app, html) => {
	const root = html instanceof HTMLElement ? html : html[0];
	const main = root?.querySelector(`input[name="${MODULE_ID}.statusReminders"]`);
	if (!main) return;

	const subs = ["statusRemindersAttacker", "statusRemindersDefender"]
		.map((key) => root.querySelector(`input[name="${MODULE_ID}.${key}"]`)?.closest(".form-group"))
		.filter(Boolean);

	const sync = () => {
		for (const group of subs) {
			group.classList.add("nsc-sub-setting");
			group.classList.toggle("nsc-sub-setting-disabled", !main.checked);
			group.inert = !main.checked;
		}
	};
	main.addEventListener("change", sync);
	sync();
});
