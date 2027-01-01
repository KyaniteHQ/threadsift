import { fireAll, isDeep, seed, onTheStage } from "./double-fire/firing.ts";
import { JOBS } from "./double-fire/jobs.ts";
import { pairsOf } from "./double-fire/pairs.ts";
import { ROUTES } from "./double-fire/routes.ts";
import { randomFrom } from "./double-fire/stage.ts";

const SAMPLE = 12;

onTheStage();

const pairs = pairsOf([...ROUTES, ...JOBS]);
const random = randomFrom(seed);
const sample = new Set(Array.from({ length: SAMPLE }, () => random.below(pairs.length)));

fireAll(isDeep ? pairs : pairs.filter((_, at) => sample.has(at)), "test/double-fire-pairs.test.ts");
