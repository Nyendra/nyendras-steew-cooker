/**
 * Map Pins
 * Shows the pins of the city maps on the D&D map site (dnd-map) as notes on the matching Foundry scenes.
 * The site is the only place to change pins: a sync makes the notes match it, and nothing is ever sent back.
 *
 * The site knows which scene belongs to which city map. Everything Foundry needs afterwards is kept in flags:
 * - Scene: cityMap = { id, title }
 * - Note:  mapPin = { id, icon, color, hidden }
 */

const MODULE_ID = "nyendras-steew-cooker";
const PING_QUERY = `${MODULE_ID}.pingMapPin`;

export class MapPins {

	/**
	 * City maps that could not be synced the last time, with the reason. Not stored.
	 * @type {{id: number, title: string, reason: string}[]}
	 */
	static problems = [];

	/**
	 * The map pin data of a note
	 * @param {NoteDocument} note - The note to check
	 * @returns {{id: number, icon: string, color: string, hidden: boolean}|undefined} Undefined for normal notes
	 */
	static getPin(note) {
		return note.flags[MODULE_ID]?.mapPin;
	}

	/**
	 * The city map shown on a scene
	 * @param {Scene} scene - The scene to check
	 * @returns {{id: number, title: string}|undefined} Undefined for scenes without one
	 */
	static getCity(scene) {
		return scene.flags[MODULE_ID]?.cityMap;
	}

	/**
	 * Address of the map site, without trailing slash
	 * @returns {string} Empty when not configured
	 */
	static get siteUrl() {
		return game.settings.get(MODULE_ID, "mapSiteUrl").trim().replace(/\/+$/, "");
	}

	/**
	 * Get the city maps and their pins from the map site.
	 * This runs in the browser of the GM and uses their own login on the site, so there is no key to store.
	 * @returns {Promise<Object[]>} The city maps
	 */
	static async #fetchCities() {
		const site = this.siteUrl;
		if (!site) throw new Error("Set the address of the map site in the module settings first.");

		let response;
		try {
			response = await fetch(`${site}/api/foundry/cities`, { credentials: "include" });
		} catch {
			throw new Error(`Could not read the map site at ${site}. Check the address, and that FOUNDRY_URL on the map site is ${window.location.origin}.`);
		}

		if (response.status === 401) throw new Error(`Log in to ${site} in this browser first, then sync again.`);
		if (response.status === 403) throw new Error(`Your account on ${site} has to be an admin to sync the pins.`);
		if (!response.ok) throw new Error(`The map site answered with an error (${response.status}).`);
		return response.json();
	}

	/**
	 * Make the notes on the linked scenes match the map site
	 * @param {number} [cityId] - Only sync this city map, otherwise all of them
	 */
	static async sync(cityId) {
		const inScope = (id) => cityId === undefined || id === cityId;
		const cities = await this.#fetchCities();

		// Match the city maps with the scenes
		const linked = new Map();
		const problems = this.problems.filter(p => !inScope(p.id));
		for (const city of cities) {
			const scene = city.sceneId ? game.scenes.get(city.sceneId) : null;
			const other = scene ? linked.get(scene) : null;

			if (scene && !other) linked.set(scene, city);
			else if (inScope(city.id)) {
				let reason = "No Foundry scene set on the map site";
				if (other) reason = `Uses the same scene as ${other.title}`;
				else if (city.sceneId) reason = `Scene ${city.sceneId} does not exist`;
				problems.push({ id: city.id, title: city.title, reason });
			}
		}
		this.problems = problems;

		// Clean up scenes that no longer belong to their city map, for example after linking another scene
		for (const scene of game.scenes) {
			const current = this.getCity(scene);
			if (!current || !inScope(current.id) || linked.get(scene)?.id === current.id) continue;
			await this.#syncNotes(scene, []);
			await scene.unsetFlag(MODULE_ID, "cityMap");
		}

		let pinCount = 0;
		let cityCount = 0;
		for (const [scene, city] of linked) {
			if (!inScope(city.id)) continue;
			this.#checkProportions(scene, city);
			await this.#syncNotes(scene, city.pins.map(pin => this.#getNoteData(scene, city, pin)));
			await scene.setFlag(MODULE_ID, "cityMap", { id: city.id, title: city.title });
			pinCount += city.pins.length;
			cityCount++;
		}

		if (cityCount) ui.notifications.info(`Synced ${pinCount} pin(s) on ${cityCount} city map(s).`);
		if (problems.some(p => inScope(p.id))) {
			ui.notifications.warn(`Not synced: ${problems.filter(p => inScope(p.id)).map(p => `${p.title} (${p.reason})`).join(", ")}`);
		}
	}

	/**
	 * Create, update and delete the map pin notes on a scene
	 * @param {Scene} scene - The scene to update
	 * @param {Object[]} wanted - Note data of all map pins that should be on the scene
	 */
	static async #syncNotes(scene, wanted) {
		const options = { [MODULE_ID]: { sync: true } };
		const existing = new Map();
		const toDelete = [];
		for (const note of scene.notes) {
			const pin = this.getPin(note);
			if (!pin) continue;
			if (existing.has(pin.id)) toDelete.push(note.id);
			else existing.set(pin.id, note);
		}

		const toCreate = [];
		const toUpdate = [];
		for (const data of wanted) {
			const { id } = data.flags[MODULE_ID].mapPin;
			const note = existing.get(id);
			if (note) toUpdate.push({ _id: note.id, ...data });
			else toCreate.push(data);
			existing.delete(id);
		}
		toDelete.push(...Array.from(existing.values(), note => note.id));

		if (toDelete.length) await scene.deleteEmbeddedDocuments("Note", toDelete, options);
		if (toUpdate.length) await scene.updateEmbeddedDocuments("Note", toUpdate, options);
		if (toCreate.length) await scene.createEmbeddedDocuments("Note", toCreate, options);
	}

	/**
	 * Note data for a pin. Pin positions are pixels of the city map image, which fills the scene.
	 */
	static #getNoteData(scene, city, pin) {
		const { sceneX, sceneY, sceneWidth, sceneHeight } = scene.dimensions;
		return {
			x: Math.round(sceneX + (pin.x * sceneWidth / city.width)),
			y: Math.round(sceneY + (pin.y * sceneHeight / city.height)),
			text: pin.title,
			// Notes without an author are visible to everyone, MapPinNote hides the pins that are only for the GM
			author: null,
			global: true,
			locked: true,
			textAnchor: CONST.TEXT_ANCHOR_POINTS.TOP,
			flags: {
				[MODULE_ID]: {
					mapPin: { id: pin.id, icon: pin.icon, color: pin.color, hidden: pin.hidden }
				}
			}
		};
	}

	/**
	 * Warn when the scene can't be showing the same image as the city map
	 */
	static #checkProportions(scene, city) {
		const { sceneWidth, sceneHeight } = scene.dimensions;
		const difference = (sceneWidth / sceneHeight) / (city.width / city.height);
		if (Math.abs(difference - 1) > 0.01) {
			ui.notifications.warn(`The scene for ${city.title} does not have the same proportions as its city map, so the pins may be in the wrong place.`);
		}
	}

	/**
	 * View the scene of a pin and highlight the pin
	 * @param {NoteDocument} note - The note of the pin
	 */
	static async show(note) {
		if (canvas.scene !== note.parent) await note.parent.view();
		if (!note.object) return;

		// The pins can't be seen while the map notes are switched off
		const toggle = foundry.canvas.layers.NotesLayer.TOGGLE_SETTING;
		if (!game.settings.get("core", toggle)) await game.settings.set("core", toggle, true);

		await canvas.animatePan({ x: note.x, y: note.y, scale: Math.max(canvas.stage.scale.x, 0.5), duration: 500 });
		this.#drawPing(note, game.user);
	}

	/**
	 * Ping a pin on the scene that is viewed, only for the current user. Never switches scenes.
	 * @param {NoteDocument} note - The note of the pin
	 */
	static ping(note) {
		if (!canvas.ready || canvas.scene !== note.parent) {
			ui.notifications.info(`"${note.text}" is on the map of ${this.getCity(note.parent)?.title}, which you are not viewing now.`);
			return;
		}
		this.#drawPing(note, game.user);
	}

	/**
	 * Ping a pin for the players that are viewing its scene. The GM does not have to view it: Foundry ignores
	 * normal pings from users on another scene, so this asks the clients of the players to draw it.
	 * @param {NoteDocument} note - The note of the pin
	 */
	static async pingForPlayers(note) {
		if (canvas.ready && canvas.scene === note.parent) this.#drawPing(note, game.user);

		const players = game.users.filter(u => u.active && !u.isGM && u.viewedScene === note.parent.id);
		if (!players.length) {
			ui.notifications.warn(`No players are viewing the map of ${this.getCity(note.parent)?.title}.`);
			return;
		}
		await User.implementation.queryMany(players, PING_QUERY, { uuid: note.uuid }, { timeout: 5000 });
	}

	/**
	 * Draw a ping on a pin and highlight it, only for the current user
	 * @param {NoteDocument} note - The note of the pin
	 * @param {User} user - The user who pinged
	 */
	static #drawPing(note, user) {
		note.object?.highlight();
		canvas.controls.handlePing(user, { x: note.x, y: note.y }, { scene: note.parent.id });
	}

	/**
	 * Listen for pings from the GM. Has to run during init.
	 */
	static registerPing() {
		CONFIG.queries[PING_QUERY] = async ({ uuid }, { user }) => {
			if (!user.isGM) return;
			const note = await fromUuid(uuid);
			if (note && canvas.ready && canvas.scene === note.parent) this.#drawPing(note, user);
		};
	}
}

/**
 * Map pins can only be changed by a sync
 */
function blockManualChange(note, options) {
	if (!MapPins.getPin(note) || options[MODULE_ID]?.sync) return;
	ui.notifications.warn(`"${note.text}" is a pin from the map site and can only be changed there.`);
	return false;
}

Hooks.on("preUpdateNote", (note, changes, options) => blockManualChange(note, options));
Hooks.on("preDeleteNote", (note, options) => blockManualChange(note, options));
