import { createRoute, z } from "@hono/zod-openapi";
import type { OpenAPIHono } from "@hono/zod-openapi";

import {
  ErrorResponseSchema,
  UnavailableResponseSchema,
} from "../../../core/contract/error-wire.ts";
import {
  EXPORT_CHANGE_PASSES,
  EXPORT_KEEP_MS,
  EXPORT_DOWNLOAD_PATH,
  ExportStatusSchema,
  REFUSED_ITEMS_SHOWN,
  SETTLE_MS,
} from "../../../core/contract/export-contract.ts";
import { MAX_ATTEMPTS } from "../../../core/contract/job-contract.ts";
import {
  RESTORE_DIRECTORY_BYTES,
  RESTORE_MAX_BYTES,
  RESTORING_CODE,
} from "../../../core/contract/restore-contract.ts";
import { HOUR_MS, MINUTE_MS } from "../../../core/contract/time-units.ts";
import type { Ports } from "../../../core/kernel/ports.ts";
import { access } from "../../../http/access.ts";
import {
  accessNote,
  accessRefusals,
  cacheHeaderList,
  jsonBody,
  noContent,
} from "../../../http/openapi.ts";
import { notFound } from "../../../http/refusals.ts";
import { IdParamSchema } from "../../../http/route-input.ts";
import { zipStream } from "../core/export-download.ts";
import { deleteExport, exportStatus, readyExport } from "../core/export-run.ts";
import { startExport } from "../core/export-start.ts";

const ZipBytesSchema = z.string().openapi({ format: "binary" });

const OWNER = access("owner");

const DOWNLOAD = access("owner", { cache: "file" });

const LEAK =
  " A leaked agent token must not copy the library in one request, so no scope opens this route.";

const startRoute = createRoute({
  method: "post",
  path: "/api/export",
  middleware: OWNER,
  description: accessNote(OWNER, LEAK),
  responses: {
    202: noContent(
      `An export started and its first slice is queued. \`GET /api/export\` answers its \`id\`. The export is a chain of job slices that survives a restart. A ready export that already exists is replaced and its objects are deleted.`,
    ),
    ...accessRefusals(OWNER),
    409: jsonBody(
      ErrorResponseSchema,
      "An export is running already. Wait for it, or delete it with `DELETE /api/export?id={id}`.",
    ),
    503: jsonBody(
      UnavailableResponseSchema,
      "A Restore holds the library (`code` is `restoring`), so no export starts and a ready export stays. Start the export after the Restore has finished or been cancelled.",
    ),
  },
});

const HELD_START = {
  error:
    "A restore holds the library, so no export starts until the restore has finished or been cancelled.",
  code: RESTORING_CODE,
} as const;

const statusRoute = createRoute({
  method: "get",
  path: "/api/export",
  middleware: OWNER,
  description: accessNote(OWNER, LEAK),
  responses: {
    200: jsonBody(
      ExportStatusSchema,
      `The newest export, or \`{ "state": "none" }\` when there is none or it has expired. \`running\` carries \`entries\`, \`dataBytes\` and \`openItems\`, the number of Items read so far that had an open fetch, Digest or X verification. \`ready\` carries \`entries\` and \`openItems\` too, \`zipBytes\`, the size of the download, \`suppliedDigests\`, which is true when an Item that a Restore of the zip brings back holds a Digest it was saved with and no Digest job has published yet, \`pendingPages\`, which is true when such an Item holds a page that the Extension sent and no fetch has published yet, \`directoryBytes\`, the size of the list of files in the zip, \`refusedRecords\`, how many written records a Restore of the zip refuses (a record that changed while the export ran can count more than once), \`refusedItems\`, up to ${String(REFUSED_ITEMS_SHOWN)} Items that hold one, \`incompleteFiles\`, how many stored texts and images a Restore of the zip leaves out because the file is gone or over its limit (one that is looked for again while the export runs can count more than once), and \`incompleteItems\`, up to ${String(REFUSED_ITEMS_SHOWN)} Items that hold one. A Restore refuses the whole zip when \`refusedRecords\` is over 0, \`zipBytes\` is over ${String(RESTORE_MAX_BYTES)} or \`directoryBytes\` is over ${String(RESTORE_DIRECTORY_BYTES)}. Its \`openItems\`, \`suppliedDigests\` and \`pendingPages\` describe the library as it was when the export finished. It is kept ${String(EXPORT_KEEP_MS / HOUR_MS)} hours after it finished. \`failed\` is answered for ${String(EXPORT_KEEP_MS / HOUR_MS)} hours after the export failed, also once its objects are deleted, and carries a \`failure\` word: \`gave-up\` (a slice failed ${String(MAX_ATTEMPTS)} times, also in a second round some minutes later), \`x-post-removed\` (the export held a post X required Threadsift to remove, so its zip was deleted), \`record-refused\` (an Item holds a saved page that Restore could not read back) or \`library-busy\` (the library still changed after the export had written the changes made while it ran ${String(EXPORT_CHANGE_PASSES)} times). An export the owner stopped, or a newer export replaced, is never returned: the first reads as \`none\` and the second is never the newest.`,
    ),
    ...accessRefusals(OWNER),
  },
});

const downloadRoute = createRoute({
  method: "get",
  path: EXPORT_DOWNLOAD_PATH,
  middleware: DOWNLOAD,
  description: accessNote(DOWNLOAD, LEAK),
  request: { params: IdParamSchema },
  responses: {
    200: {
      description: `The export as one zip, streamed from the stored slices in order. \`Content-Disposition\` is \`attachment; filename="threadsift-<UTC date>.zip"\`, \`Content-Length\` is \`zipBytes\`, and every answer of this route, errors included, carries ${cacheHeaderList("file")}. A client that disconnects ends the stream. There are no range requests: a download that breaks off has to start again from the beginning.`,
      content: { "application/zip": { schema: ZipBytesSchema } },
    },
    ...accessRefusals(OWNER),
    404: jsonBody(
      ErrorResponseSchema,
      "No export has this id, or it is not `ready`: it is still running, failed, expired or replaced.",
    ),
  },
});

const deleteRoute = createRoute({
  method: "delete",
  path: "/api/export",
  middleware: OWNER,
  description: accessNote(OWNER, LEAK),
  request: { query: IdParamSchema },
  responses: {
    204: noContent(
      `The export that \`id\` names is gone from \`GET /api/export\`. Only the newest export can be named, so a page that shows an older export cannot delete a newer one. A ready or failed export has its stored objects deleted at once. A running export stops, and the sweep deletes its objects ${String(SETTLE_MS / MINUTE_MS)} minutes later. A slice that a pause held past that point can still write afterwards, and a later sweep deletes what it wrote.`,
    ),
    ...accessRefusals(OWNER),
    404: jsonBody(
      ErrorResponseSchema,
      "The newest export is not the one that `id` names, or there is none.",
    ),
  },
});

export function registerExportRoutes(app: OpenAPIHono, ports: Ports): void {
  app.openapi(startRoute, async (c) => {
    const started = await startExport(ports);

    switch (started.kind) {
      case "started":
        return c.body(null, 202);
      case "running":
        return c.json({ error: "An export is running already" }, 409);
      case "restoring":
        return c.json(HELD_START, 503);
      default:
        return started satisfies never;
    }
  });

  app.openapi(statusRoute, async (c) => c.json(await exportStatus(ports.db), 200));

  app.openapi(downloadRoute, async (c) => {
    const ready = await readyExport(ports.db, c.req.valid("param").id);

    if (ready === null) return notFound(c);

    const zip = ports.sizedBody(zipStream(ports.files, ready.ranges), ready.size);

    return c.body(zip, 200, {
      "content-type": "application/zip",
      "content-length": String(ready.size),
      "content-disposition": `attachment; filename="${ready.filename}"`,
    });
  });

  app.openapi(deleteRoute, async (c) => {
    const deleted = await deleteExport(ports, c.req.valid("query").id);

    return deleted === "none" ? notFound(c) : c.body(null, 204);
  });
}
