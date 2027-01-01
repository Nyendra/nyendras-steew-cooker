/**
 * Equipment Sidebar Tab
 * GM-only sidebar tab with a compact overview of the equipped items and their durability for each player.
 * Everything that changes items stays in the Player Equipment Viewer dialog.
 */

import { PlayerEquipmentViewer } from "./player-equipment-viewer.js";

export class EquipmentSidebarTab extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.sidebar.AbstractSidebarTab
) {
	// Also the key in CONFIG.ui and Sidebar.TABS. Core does not handle hyphens in this name.
	static tabName = "nscEquipment";

	static DEFAULT_OPTIONS = {
		window: {
			title: "Player Equipment"
		},
		actions: {
			openViewer: EquipmentSidebarTab.#onOpenViewer
		}
	};

	static PARTS = {
		header: {
			template: "modules/nyendras-steew-cooker/templates/equipment-sidebar-header.hbs"
		},
		players: {
			template: "modules/nyendras-steew-cooker/templates/equipment-sidebar-players.hbs",
			scrollable: [""]
		}
	};

	/**
	 * User ids of the collapsed players, so they stay collapsed when the tab re-renders
	 * @type {Set<string>}
	 */
	#collapsed = new Set();

	/**
	 * Add the tab to the sidebar. Has to run during init, before the sidebar is created.
	 */
	static register() {
		CONFIG.ui[this.tabName] = this;

		// The sidebar shows the tabs in the order of this object, so rebuild it to get above the settings tab
		const { Sidebar } = foundry.applications.sidebar;
		const tabs = Object.entries(Sidebar.TABS);
		const settingsIndex = tabs.findIndex(([id]) => id === "settings");
		tabs.splice(settingsIndex === -1 ? tabs.length : settingsIndex, 0, [this.tabName, {
			tooltip: "Player Equipment",
			icon: "fas fa-shield-alt",
			gmOnly: true
		}]);
		Sidebar.TABS = Object.fromEntries(tabs);

		const isPlayerCharacter = (actor) => game.users.some(u => !u.isGM && u.character === actor);
		const onItemChange = (item) => {
			if (isPlayerCharacter(item.parent)) this.refresh();
		};

		Hooks.on("createItem", onItemChange);
		Hooks.on("updateItem", onItemChange);
		Hooks.on("deleteItem", onItemChange);
		Hooks.on("updateActor", (actor, changes) => {
			if ("name" in changes && isPlayerCharacter(actor)) this.refresh();
		});
		Hooks.on("deleteActor", () => this.refresh());
		Hooks.on("createUser", () => this.refresh());
		Hooks.on("updateUser", () => this.refresh());
		Hooks.on("deleteUser", () => this.refresh());
	}

	/**
	 * Re-render the tab if it is shown. Debounced, since reducing durability updates many items in a row.
	 */
	static refresh = foundry.utils.debounce(() => ui[EquipmentSidebarTab.tabName]?.render(), 100);

	_canRender(options) {
		if (!game.user.isGM) return false;
		return super._canRender(options);
	}

	async _prepareContext(options) {
		const context = await super._prepareContext(options);
		const showNames = game.settings.get("nyendras-steew-cooker", "showDurabilityNames");

		const prepareItem = (item) => ({
			...item,
			// Same display as the durability column on the character sheet, the tooltip has the other one
			durabilityText: showNames ? item.durabilityLabel : `${item.durability}%`,
			durabilityTooltip: showNames ? `${item.durability}%` : item.durabilityLabel
		});

		context.players = PlayerEquipmentViewer.getPlayerEquipment().map(player => ({
			id: player.id,
			name: player.name,
			characterName: player.characterName,
			open: !this.#collapsed.has(player.id),
			sections: [
				{ title: "Weapons", items: player.weapons.map(prepareItem), empty: "No weapons equipped" },
				{ title: "Equipment", items: player.equipment.map(prepareItem), empty: "No equipment equipped" }
			]
		}));

		return context;
	}

	_attachPartListeners(partId, htmlElement, options) {
		super._attachPartListeners(partId, htmlElement, options);

		htmlElement.querySelectorAll("details[data-user-id]").forEach(details => {
			details.addEventListener("toggle", () => {
				if (details.open) this.#collapsed.delete(details.dataset.userId);
				else this.#collapsed.add(details.dataset.userId);
			});
		});
	}

	static #onOpenViewer() {
		new PlayerEquipmentViewer().render(true);
	}
}
