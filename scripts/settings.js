/**
 * Settings Registration
 * Registers all module settings
 */

import { PlayerEquipmentViewer } from "./player-equipment-viewer.js";
import { DurabilityNamingConfig } from "./durability-naming-config.js";
import { SteewCookerTab } from "./sidebar-tab.js";

Hooks.once("init", () => {
	// Player Equipment Viewer menu button
	game.settings.registerMenu("nyendras-steew-cooker", "playerEquipmentViewer", {
		name: "View Player Equipment",
		label: "Open Equipment Viewer",
		hint: "View all equipped weapons and equipment for each player.",
		icon: "fas fa-shield-alt",
		type: PlayerEquipmentViewer,
		restricted: true
	});

	// Durability Naming Configuration menu button
	game.settings.registerMenu("nyendras-steew-cooker", "durabilityNamingConfig", {
		name: "Durability Naming",
		label: "Configure Durability",
		hint: "Customize durability tier names and colors.",
		icon: "fas fa-wrench",
		type: DurabilityNamingConfig,
		restricted: true
	});

	// Durability tiers setting (hidden from config UI)
	game.settings.register("nyendras-steew-cooker", "durabilityTiers", {
		scope: "world",
		config: false,
		type: Array,
		default: DurabilityNamingConfig.getDefaultTiers(),
		onChange: () => SteewCookerTab.refreshEquipment()
	});

	// Show durability names instead of percentage
	game.settings.register("nyendras-steew-cooker", "showDurabilityNames", {
		scope: "world",
		config: false,
		type: Boolean,
		default: false,
		onChange: () => SteewCookerTab.refreshEquipment()
	});

	// Chat Trash Icon setting
	game.settings.register("nyendras-steew-cooker", "enableChatTrashIcon", {
		name: "Enable Chat Trash Icon",
		hint: "Show a quick delete button on chat messages for GMs.",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});

	// Map site the city map pins are synced from
	game.settings.register("nyendras-steew-cooker", "mapSiteUrl", {
		name: "Map Site Address",
		hint: "Address of the D&D map site, to show the pins of its city maps on your scenes. Sync them on the Map Pins view of this module's sidebar tab.",
		scope: "world",
		config: true,
		type: String,
		default: ""
	});

	// Combat End Message setting
	game.settings.register("nyendras-steew-cooker", "enableCombatEndMessage", {
		name: "Combat End Equipment Prompt",
		hint: "Whisper a GM-only chat message when combat ends, with a button to open the equipment viewer.",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});

	// Defender Wins on Tie setting
	game.settings.register("nyendras-steew-cooker", "defenderWinsOnTie", {
		name: "Defender Wins on Tie",
		hint: "If enabled, attack rolls that match AC will count as a miss.",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});

	// Crit damage choice (RSReforged integration)
	game.settings.register("nyendras-steew-cooker", "critDamageChoice", {
		name: "Choice option on crit roll",
		hint: "Requires RSReforged with 'Roll Damage Manually' enabled. When damage is rolled for a critical hit, ask whether to use Double Dice, Double Damage or an Effect.",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});

	// Status reminders on attack
	game.settings.register("nyendras-steew-cooker", "statusReminders", {
		name: "Status Reminders on Attack",
		hint: "When an attack is rolled with a target selected, whisper the GM a short reminder of statuses that affect attacking or defending (5e 2014 rules).",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});

	game.settings.register("nyendras-steew-cooker", "statusRemindersAttacker", {
		name: "Status Reminders: Attacker",
		hint: "Include statuses on the attacker.",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});

	game.settings.register("nyendras-steew-cooker", "statusRemindersDefender", {
		name: "Status Reminders: Defender",
		hint: "Include statuses on the targeted defender(s).",
		scope: "world",
		config: true,
		type: Boolean,
		default: true
	});
});
