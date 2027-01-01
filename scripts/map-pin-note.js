/**
 * Map Pin Note
 * Draws the notes of map pins the way the map site does: a colored pin with an icon, always the same size on
 * screen, with the name on hover. Other notes are not changed.
 */

import { MapPins } from "./map-pins.js";

// The pin shape of the map site, 32 x 44 with the tip at 16, 43
const PIN_PATH = "M16 1C7.7 1 1 7.6 1 15.8 1 27 16 43 16 43S31 27 31 15.8C31 7.6 24.3 1 16 1z";
const PIN_WIDTH = 32;
const PIN_TIP = { x: 16, y: 43 };

// Space around the pin for its shadow and badge
const MARGIN = 8;
const IMAGE_WIDTH = PIN_WIDTH + (2 * MARGIN);
const IMAGE_HEIGHT = 44 + (2 * MARGIN);

// Drawn larger, to stay sharp on high resolution screens
const IMAGE_SCALE = 4;

const HOVER_SCALE = 1.15;
const LABEL_FONT_SIZE = 20;
const HIGHLIGHT_DURATION = 4000;

/**
 * Black or white, whichever is easiest to read on a color
 * @param {string} color - Hex color code
 * @returns {string} Hex color code
 */
export function getContrastColor(color) {
	const [r, g, b] = foundry.utils.Color.from(color).rgb.map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
	return (0.2126 * r) + (0.7152 * g) + (0.0722 * b) > 0.45 ? "#1b1d22" : "#ffffff";
}

/**
 * Draw a Font Awesome icon on a canvas. Foundry has all icons the map site uses.
 */
async function drawIcon(ctx, icon, x, y, size, color) {
	const element = document.createElement("i");
	element.className = `fa-solid fa-${icon}`;
	document.body.append(element);
	const glyph = getComputedStyle(element, "::before").content.match(/"(.+?)"/)?.[1];
	const { fontFamily } = getComputedStyle(element);
	element.remove();
	if (!glyph) return;

	const font = `900 ${size}px ${fontFamily}`;
	await document.fonts.load(font, glyph);
	ctx.font = font;
	ctx.textAlign = "center";
	ctx.textBaseline = "middle";
	ctx.fillStyle = color;
	ctx.fillText(glyph, x, y);
}

const textures = new Map();

/**
 * Get the image of a pin. Pins that look the same share one.
 * @returns {Promise<PIXI.Texture>} The texture
 */
function getPinTexture({ icon, color, hidden }) {
	const key = `${icon}|${color}|${hidden}`;
	if (!textures.has(key)) textures.set(key, createPinTexture(icon, color, hidden));
	return textures.get(key);
}

async function createPinTexture(icon, color, hidden) {
	const image = document.createElement("canvas");
	image.width = IMAGE_WIDTH * IMAGE_SCALE;
	image.height = IMAGE_HEIGHT * IMAGE_SCALE;
	const ctx = image.getContext("2d");
	ctx.scale(IMAGE_SCALE, IMAGE_SCALE);
	ctx.translate(MARGIN, MARGIN);

	// Pin
	const path = new Path2D(PIN_PATH);
	ctx.save();
	ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
	ctx.shadowBlur = 4 * IMAGE_SCALE;
	ctx.shadowOffsetY = 2 * IMAGE_SCALE;
	ctx.fillStyle = color;
	ctx.fill(path);
	ctx.restore();
	ctx.strokeStyle = "rgba(0, 0, 0, 0.55)";
	ctx.lineWidth = 1.5;
	ctx.stroke(path);
	await drawIcon(ctx, icon, 16, 16, 14, getContrastColor(color));

	// Badge for pins that only the GM can see
	if (hidden) {
		ctx.beginPath();
		ctx.arc(29, 4, 8, 0, 2 * Math.PI);
		ctx.fillStyle = "#2a2340";
		ctx.fill();
		ctx.strokeStyle = "#b9a7ff";
		ctx.lineWidth = 1;
		ctx.stroke();
		await drawIcon(ctx, "eye-slash", 29, 4, 8, "#b9a7ff");
	}

	return PIXI.Texture.from(image, { mipmap: PIXI.MIPMAP_MODES.ON });
}

/**
 * The pin itself, with its tip at the position of the note
 */
class MapPinIcon extends foundry.canvas.containers.ControlIcon {
	#pin;
	#texture;

	constructor(pin) {
		super();
		this.#pin = pin;
		this.bg.visible = false;
		this.border.visible = false;
		this.cursor = "default";
	}

	async _draw() {
		this.#texture = await getPinTexture(this.#pin);
	}

	_refresh() {
		this.icon.texture = this.#texture;
		this.icon.width = IMAGE_WIDTH;
		this.icon.height = IMAGE_HEIGHT;
		this.icon.position.set(-PIN_TIP.x - MARGIN, -PIN_TIP.y - MARGIN);
		this.hitArea = new PIXI.Rectangle(-PIN_TIP.x, -PIN_TIP.y, PIN_WIDTH, PIN_TIP.y);
		foundry.canvas.interaction.MouseInteractionManager.emulateMoveEvent();
	}
}

/**
 * Add the map pins to the note class that is in use. Has to run during init.
 */
export function registerMapPinNote() {
	CONFIG.Note.objectClass = class MapPinNote extends CONFIG.Note.objectClass {
		#highlightTimeout = null;

		get mapPin() {
			return MapPins.getPin(this.document);
		}

		get isVisible() {
			if (this.mapPin?.hidden && !game.user.isGM) return false;
			return super.isVisible;
		}

		_drawControlIcon() {
			return this.mapPin ? new MapPinIcon(this.mapPin) : super._drawControlIcon();
		}

		_getTextStyle() {
			const style = super._getTextStyle();
			if (this.mapPin) style.fontSize = LABEL_FONT_SIZE;
			return style;
		}

		_refreshState() {
			super._refreshState();
			if (!this.mapPin) return;
			if (this.#highlightTimeout) {
				this.tooltip.visible = true;
				this.zIndex = 1;
			}
			this.refreshMapPinSize();
		}

		_refreshTooltip() {
			super._refreshTooltip();
			if (this.mapPin) this.refreshMapPinSize();
		}

		/**
		 * Undo the zoom of the canvas, so the pin and its name keep the same size on screen
		 */
		refreshMapPinSize() {
			const scale = 1 / canvas.stage.scale.x;
			const pinScale = scale * (this.hover || this.#highlightTimeout ? HOVER_SCALE : 1);
			this.controlIcon.scale.set(pinScale);
			this.tooltip.scale.set(scale);
			this.tooltip.position.set(0, -(PIN_TIP.y + 2) * pinScale);
		}

		/**
		 * Enlarge the pin and show its name for a few seconds, only for the current user
		 */
		highlight() {
			clearTimeout(this.#highlightTimeout);
			this.#highlightTimeout = setTimeout(() => {
				this.#highlightTimeout = null;
				if (!this.destroyed) this.renderFlags.set({ refreshState: true });
			}, HIGHLIGHT_DURATION);
			this.renderFlags.set({ refreshState: true });
		}

		_onUpdate(changed, options, userId) {
			super._onUpdate(changed, options, userId);
			if (this.mapPin && "flags" in changed) this.renderFlags.set({ redraw: true });
		}

		// Map pins are read only, they can only be hovered
		_canControl(user, event) {
			return this.mapPin ? false : super._canControl(user, event);
		}

		_canConfigure(user, event) {
			return this.mapPin ? false : super._canConfigure(user, event);
		}

		_canHUD(user, event) {
			return this.mapPin ? false : super._canHUD(user, event);
		}
	};

	let lastScale = null;
	Hooks.on("canvasPan", () => {
		const scale = canvas.stage.scale.x;
		if (scale === lastScale) return;
		lastScale = scale;
		for (const note of canvas.notes.placeables) {
			if (note.mapPin && note.controlIcon) note.refreshMapPinSize();
		}
	});
}
