import { recordingFetcher } from "../fetcher-record.ts";

export const asked: Array<string> = [];

export default recordingFetcher(asked);
