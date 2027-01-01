/**
 * Sidebar Tab
 * Sidebar tab of this module, with two views:
 * - Equipment (GM only): compact overview of the equipped items and their durability for each player. Everything
 *   that changes items stays in the Player Equipment Viewer dialog.
 * - Map Pins: the pins of the map site that are shown on scenes, see map-pins.js. Players can only ping them.
 */

import { PlayerEquipmentViewer } from "./player-equipment-viewer.js";
import { MapPins } from "./map-pins.js";
import { getContrastColor } from "./map-pin-note.js";

const TEMPLATES = "modules/nyendras-steew-cooker/templates";

export class SteewCookerTab extends foundry.applications.api.HandlebarsApplicationMixin(
	foundry.applications.sidebar.AbstractSidebarTab
) {
	// Also the key in CONFIG.ui and Sidebar.TABS. Core does not handle hyphens in this name.
	static tabName = "steewCooker";

	static DEFAULT_OPTIONS = {
		window: {
			title: "Nyendra's Steew Cooker"
		},
		actions: {
			showView: SteewCookerTab.#onShowView,
			openViewer: SteewCookerTab.#onOpenViewer,
			syncAll: SteewCookerTab.#onSyncAll,
			syncCity: SteewCookerTab.#onSyncCity,
			showPin: SteewCookerTab.#onShowPin
		}
	};

	static PARTS = {
		views: {
			template: `${TEMPLATES}/sidebar-views.hbs`
		},
		equipmentHeader: {
			template: `${TEMPLATES}/sidebar-equipment-header.hbs`
		},
		equipment: {
			template: `${TEMPLATES}/sidebar-equipment.hbs`,
			scrollable: [""]
		},
		pinsHeader: {
			template: `${TEMPLATES}/sidebar-pins-header.hbs`
		},
		pins: {
			template: `${TEMPLATES}/sidebar-pins.hbs`,
			scrollable: [""]
		}
	};

	/**
	 * The view that is shown, "equipment" or "pins"
	 * @type {string}
	 */
	#view = game.user.isGM ? "equipment" : "pins";

	/**
	 * The collapsed players and city maps, so they stay collapsed when the tab re-renders
	 * @type {Set<string>}
	 */
	#collapsed = new Set();

	/**
	 * Search text for the pins
	 * @type {string}
	 */
	#search = "";

	/**
	 * Whether the pins are being synced
	 * @type {boolean}
	 */
	#syncing = false;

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
			tooltip: "Nyendra's Steew Cooker",
			icon: "fa-solid fa-cauldron"
		}]);
		Sidebar.TABS = Object.fromEntries(tabs);

		// Equipment
		const isPlayerCharacter = (actor) => game.users.some(u => !u.isGM && u.character === actor);
		const onItemChange = (item) => {
			if (isPlayerCharacter(item.parent)) this.refreshEquipment();
		};
		Hooks.on("createItem", onItemChange);
		Hooks.on("updateItem", onItemChange);
		Hooks.on("deleteItem", onItemChange);
		Hooks.on("updateActor", (actor, changes) => {
			if ("name" in changes && isPlayerCharacter(actor)) this.refreshEquipment();
		});
		Hooks.on("deleteActor", () => this.refreshEquipment());
		Hooks.on("createUser", () => this.refreshEquipment());
		Hooks.on("updateUser", () => this.refreshEquipment());
		Hooks.on("deleteUser", () => this.refreshEquipment());

		// Map pins
		const onNoteChange = (note) => {
			if (MapPins.getPin(note)) this.refreshPins();
		};
		Hooks.on("createNote", onNoteChange);
		Hooks.on("updateNote", onNoteChange);
		Hooks.on("deleteNote", onNoteChange);
		Hooks.on("createScene", () => this.refreshPins());
		Hooks.on("updateScene", (scene, changes) => {
			if ("flags" in changes) this.refreshPins();
		});
		Hooks.on("deleteScene", () => this.refreshPins());
	}

	/**
	 * Re-render a view if the tab is shown. Debounced, since one action often updates many documents in a row.
	 */
	static refreshEquipment = foundry.utils.debounce(() => {
		if (game.user.isGM) ui[SteewCookerTab.tabName]?.render({ parts: ["equipment"] });
	}, 100);

	static refreshPins = foundry.utils.debounce(() => ui[SteewCookerTab.tabName]?.render({ parts: ["pins"] }), 100);

	_configureRenderParts(options) {
		const parts = super._configureRenderParts(options);
		if (!game.user.isGM) {
			delete parts.views;
			delete parts.equipmentHeader;
			delete parts.equipment;
		}
		return parts;
	}

	async _onFirstRender(context, options) {
		await super._onFirstRender(context, options);
		if (!game.user.isGM) return;
		this._createContextMenu(this._getPinContextOptions, ".nsc-map-pin", {
			fixed: true,
			hookName: "getMapPinContextOptions",
			parentClassHooks: false
		});
	}

	/**
	 * Right-click menu of a pin, for the GM
	 * @returns {ContextMenuEntry[]} The menu entries
	 */
	_getPinContextOptions() {
		return [{
			label: "Ping for players",
			icon: "fa-solid fa-bullseye",
			// Pinging a pin the players can't see would give it away
			visible: (target) => !MapPins.getPin(fromUuidSync(target.dataset.uuid))?.hidden,
			onClick: (event, target) => MapPins.pingForPlayers(fromUuidSync(target.dataset.uuid))
		}];
	}

	async _onRender(context, options) {
		await super._onRender(context, options);
		this.#updateView();
	}

	/**
	 * Show the parts of the current view, the styles hide the others
	 */
	#updateView() {
		this.element.dataset.nscView = this.#view;
		this.element.querySelectorAll('[data-action="showView"]').forEach(button => {
			button.setAttribute("aria-pressed", button.dataset.view === this.#view);
		});
	}

	async _preparePartContext(partId, context, options) {
		context = await super._preparePartContext(partId, context, options);
		if (partId === "equipment") context.players = this.#preparePlayers();
		if (partId === "pinsHeader") context.search = this.#search;
		if (partId === "pins") Object.assign(context, this.#preparePins());
		context.syncing = this.#syncing;
		context.isGM = game.user.isGM;
		return context;
	}

	#preparePlayers() {
		const showNames = game.settings.get("nyendras-steew-cooker", "showDurabilityNames");

		const prepareItem = (item) => ({
			...item,
			// Same display as the durability column on the character sheet, the tooltip has the other one
			durabilityText: showNames ? item.durabilityLabel : `${item.durability}%`,
			durabilityTooltip: showNames ? `${item.durability}%` : item.durabilityLabel
		});

		return PlayerEquipmentViewer.getPlayerEquipment().map(player => ({
			collapseId: `player-${player.id}`,
			name: player.name,
			characterName: player.characterName,
			open: !this.#collapsed.has(`player-${player.id}`),
			sections: [
				{ title: "Weapons", items: player.weapons.map(prepareItem), empty: "No weapons equipped" },
				{ title: "Equipment", items: player.equipment.map(prepareItem), empty: "No equipment equipped" }
			]
		}));
	}

	#preparePins() {
		const search = this.#search.trim().toLowerCase();
		const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang);

		const cities = [];
		for (const scene of game.scenes) {
			const city = MapPins.getCity(scene);
			if (!city) continue;

			const pins = scene.notes
				.filter(note => {
					const pin = MapPins.getPin(note);
					return pin && (game.user.isGM || !pin.hidden) && note.text.toLowerCase().includes(search);
				})
				.map(note => {
					const pin = MapPins.getPin(note);
					return { uuid: note.uuid, name: note.text, icon: pin.icon, color: pin.color, iconColor: getContrastColor(pin.color), hidden: pin.hidden };
				})
				.sort(byName);
			// Players don't get to see a city map without pins, all its pins may be hidden from them
			if (!pins.length && (search || !game.user.isGM)) continue;

			const collapseId = `city-${city.id}`;
			cities.push({
				id: city.id,
				name: city.title,
				// While searching everything is open, without remembering that
				collapseId: search ? null : collapseId,
				open: !!search || !this.#collapsed.has(collapseId),
				pins
			});
		}

		return {
			cities: cities.sort(byName),
			problems: search ? [] : MapPins.problems,
			empty: this.#getEmptyText(search)
		};
	}

	#getEmptyText(search) {
		if (search) return "No pins found.";
		return game.user.isGM ? "No pins yet. Use Sync all to get them from the map site." : "No pins yet.";
	}

	_attachPartListeners(partId, htmlElement, options) {
		super._attachPartListeners(partId, htmlElement, options);

		htmlElement.querySelectorAll("details[data-collapse-id]").forEach(details => {
			details.addEventListener("toggle", () => {
				if (details.open) this.#collapsed.delete(details.dataset.collapseId);
				else this.#collapsed.add(details.dataset.collapseId);
			});
		});

		htmlElement.querySelector('input[type="search"]')?.addEventListener("input", (event) => {
			this.#search = event.target.value;
			this.render({ parts: ["pins"] });
		});
	}

	/**
	 * Sync the pins, with the sync buttons disabled while it runs
	 * @param {number} [cityId] - Only sync this city map, otherwise all of them
	 */
	async #sync(cityId) {
		if (this.#syncing) return;
		this.#syncing = true;
		this.render({ parts: ["pinsHeader", "pins"] });
		try {
			await MapPins.sync(cityId);
		} catch (error) {
			console.error("Nyendra's Steew Cooker | Map pin sync failed", error);
			ui.notifications.error(error.message, { console: false });
		} finally {
			this.#syncing = false;
			this.render({ parts: ["pinsHeader", "pins"] });
		}
	}

	static #onShowView(event, target) {
		this.#view = target.dataset.view;
		this.#updateView();
	}

	static #onOpenViewer() {
		new PlayerEquipmentViewer().render(true);
	}

	static #onSyncAll() {
		return this.#sync();
	}

	static #onSyncCity(event, target) {
		return this.#sync(Number(target.dataset.cityId));
	}

	static async #onShowPin(event, target) {
		const note = await fromUuid(target.dataset.uuid);
		if (!note) return;
		if (game.user.isGM) await MapPins.show(note);
		else MapPins.ping(note);
	}
}
