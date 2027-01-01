/**
 * Nyendra's Steew Cooker
 * Main entry point
 */

import { PlayerEquipmentViewer } from "./player-equipment-viewer.js";
import { DurabilityNamingConfig } from "./durability-naming-config.js";
import { SteewCookerTab } from "./sidebar-tab.js";
import { registerMapPinNote } from "./map-pin-note.js";
import { MapPins } from "./map-pins.js";

Hooks.once("init", () => {
  SteewCookerTab.register();
  registerMapPinNote();
  MapPins.registerPing();
});

// Log module initialization
Hooks.once("ready", () => {
  console.log("Nyendra's Steew Cooker | Module initialized");

  // Add global helpers for macros
  game.nyendrasSteewCooker = {
    openEquipmentViewer: () => {
      new PlayerEquipmentViewer().render(true);
    },
    openDurabilityConfig: () => {
      new DurabilityNamingConfig().render(true);
    }
  };
});
