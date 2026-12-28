import { measure } from "../measure.ts";
import type { Floors } from "../measure.ts";
import { boxFaults } from "./boxes.ts";
import { controlFaults } from "./controls.ts";
import { ringFaults } from "./focus.ts";
import { dressed } from "./fonts.ts";
import { lostStates, rememberStates } from "./forced.ts";
import { canvasFaults, inkFaults } from "./ink.ts";
import { calm, latestPart, showLook, still } from "./look.ts";
import { markFaults } from "./marks.ts";
import {
  aimAt,
  controls,
  fillForm,
  hasChanged,
  hasNewControls,
  hasNewFloat,
  hasTyped,
  isFree,
  isThere,
  LAYER,
  layerFaults,
  layerIsOpen,
  lettersFor,
  markLayer,
  moved,
  revealedControls,
} from "./moves.ts";
import { takeShifts } from "./shifts.ts";
import {
  bigTextSpills,
  forgottenPlaces,
  grownData,
  narrowForOneTask,
  smallFields,
} from "./stress.ts";

const screenCheck = {
  aimAt,
  bigTextSpills,
  boxFaults,
  calm,
  canvasFaults,
  controlFaults,
  controls,
  dressed,
  fillForm,
  forgottenPlaces,
  grownData,
  hasChanged,
  hasNewControls,
  hasNewFloat,
  hasTyped,
  inkFaults,
  isFree,
  isThere,
  layerFaults,
  layerIsOpen,
  lettersFor,
  lostStates,
  markFaults,
  markLayer,
  measure,
  measureLayer: (floors: Floors) => measure({ ...floors, within: LAYER }),
  moved,
  narrowForOneTask,
  rememberStates,
  revealedControls,
  ringFaults,
  showLook,
  smallFields,
  latestPart,
  still,
  takeShifts,
};

export type ScreenCheck = typeof screenCheck;

Object.assign(window, { screenCheck });
