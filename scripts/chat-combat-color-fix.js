/**
 * Chat Combat Color Fix
 * Shows each target's AC as a hit/miss colored pill on attacks, with configurable tie behavior.
 * dnd5e does this on its own attack cards, but always lets the attacker win ties. RSReforged's combined
 * card has no targets at all, so there the row is added.
 */

import { isQuickRollCard, keepChatPinned, onRollSection } from "./rsreforged.js";

const ICON_HIT = "fa-check";
const ICON_MISS = "fa-xmark";

function defenderWinsOnTie() {
	return game.settings.settings.has("nyendras-steew-cooker.defenderWinsOnTie")
		&& game.settings.get("nyendras-steew-cooker", "defenderWinsOnTie");
}

/** Did the attack only match the AC, in a world where that is a miss? Critical hits always hit. */
function isLostTie(roll, ac) {
	return defenderWinsOnTie() && !roll.isCritical && Number.isNumeric(ac) && roll.total === Number(ac);
}

function isHit(roll, ac) {
	if (!Number.isNumeric(ac) || roll.isFumble) return false;
	if (roll.isCritical) return true;
	return roll.total >= Number(ac) && !isLostTie(roll, ac);
}

function setPillResult(pill, hit) {
	pill.toggleAttribute("data-hit", hit);
	pill.toggleAttribute("data-miss", !hit);
}

/** Same markup as the targets row of dnd5e's own attack card. */
function buildTargetsRow(targets, roll, { showAC, showResult }) {
	const row = document.createElement("section");
	row.className = "icon-row nsc-targets";
	const icon = document.createElement("i");
	icon.className = "fa-fw fa-solid fa-bullseye";
	icon.ariaLabel = game.i18n.localize("DND5E.CHATMESSAGE.Row.Targets");
	const list = document.createElement("ul");
	list.className = "unlist targets pills";

	for (const target of targets) {
		const pill = document.createElement("target-pill");
		if (showResult) setPillResult(pill, isHit(roll, target.ac));
		if (showAC) pill.dataset.value = target.ac ?? "∞";
		const label = document.createElement("label");
		label.textContent = target.name;
		const data = document.createElement("datalist");
		const option = document.createElement("option");
		option.value = target.token ?? target.actor ?? "";
		option.textContent = target.name;
		data.append(option);
		pill.append(label, data);
		const li = document.createElement("li");
		li.append(pill);
		list.append(li);
	}

	row.append(icon, list);
	return row;
}

/** RSReforged's combined card */
function processRollSection(section, message) {
	const roll = message.rolls[0];
	if (!roll) return;

	const { criticalSuccess = 20, criticalFailure = 1, target: ac } = roll.options;
	for (const total of section.querySelectorAll(".rsr-multiroll .dice-total")) {
		// Each total shows its own natural d20, unless that is turned off in RSReforged's settings
		const die = total.querySelector(".die-icon");
		const natural = parseInt(die?.textContent ?? roll.dice[0]?.total);
		if (!(natural > criticalFailure && natural < criticalSuccess)) continue;

		// Only natural crits and fumbles get a colored total, not every hit or miss
		total.classList.remove("success", "failure");
		die?.classList.remove("success", "failure");

		// The check mark compares against a single target's AC and lets the attacker win ties
		const icon = total.querySelector(`.icons .${ICON_HIT}`);
		if (icon && defenderWinsOnTie() && parseInt(total.textContent) === ac) {
			icon.classList.replace(ICON_HIT, ICON_MISS);
		}
	}

	const targets = message.system?.targets ?? [];
	if (!targets.length || section.querySelector(".nsc-targets")) return;

	const visibility = game.settings.get("dnd5e", "attackRollVisibility");
	// RSReforged can hide NPC totals from players, don't give the result away then
	const totalHidden = Number.isNaN(parseInt(section.querySelector(".dice-total")?.textContent));
	const row = buildTargetsRow(targets, roll, {
		showAC: game.user.isGM || visibility === "all",
		showResult: game.user.isGM || (visibility !== "none" && !totalHidden)
	});
	keepChatPinned(section, () => section.append(row));
}

/** dnd5e's own attack card */
function processAttackCard(message, html) {
	const roll = message.rolls[0];
	if (!roll) return;

	for (const pill of html.querySelectorAll(".targets target-pill[data-hit]")) {
		const uuid = pill.querySelector("option")?.getAttribute("value");
		const target = message.system?.targets?.find((t) => t.token === uuid);
		if (target && isLostTie(roll, target.ac)) setPillResult(pill, false);
	}

	if (!isLostTie(roll, roll.options.target)) return;
	const button = html.querySelector(".message-content .dice-roll");
	const icon = button?.querySelector(`.icons .${ICON_HIT}`);
	if (!icon) return;
	icon.classList.replace(ICON_HIT, ICON_MISS);
	if (button.classList.contains("success")) button.classList.replace("success", "failure");
}

// Fires after dnd5e has finished building the card's content
Hooks.on("dnd5e.renderChatMessage", (message, html) => {
	if (message.type === "attack") processAttackCard(message, html);
	else if (isQuickRollCard(message)) onRollSection(html, "attack", processRollSection);
});
