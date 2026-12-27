import { measure } from "../measure.ts";
import type { Floors } from "../measure.ts";
import { boxFaults } from "./boxes.ts";
import { controlFaults } from "./controls.ts";
import { ringFaults } from "./focus.ts";
import { lostStates, rememberStates } from "./forced.ts";
import { inkFaults } from "./ink.ts";
import { calm, showLook, still } from "./look.ts";
import {
  aimAt,
  chooseOption,
  controls,
  fillForm,
  hasChanged,
  isThere,
  LAYER,
  layerControls,
  layerFaults,
  layerIsOpen,
  markLayer,
  moved,
  optionsOf,
} from "./moves.ts";
import { takeShifts } from "./shifts.ts";

const screenCheck = {
  aimAt,
  boxFaults,
  calm,
  chooseOption,
  controlFaults,
  controls,
  fillForm,
  hasChanged,
  inkFaults,
  isThere,
  layerControls,
  layerFaults,
  layerIsOpen,
  lostStates,
  markLayer,
  measure,
  measureLayer: (floors: Floors) => measure({ ...floors, within: LAYER }),
  moved,
  optionsOf,
  rememberStates,
  ringFaults,
  showLook,
  still,
  takeShifts,
};

export type ScreenCheck = typeof screenCheck;

Object.assign(window, { screenCheck });
