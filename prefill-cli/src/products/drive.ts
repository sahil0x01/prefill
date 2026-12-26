import { randomUUID } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { basename } from "node:path";
import type { JSONContent } from "@tiptap/core";
import { moveWouldCycle } from "../../../prefill-notes/apps/notes-web/src/suite/move.ts";
import { planBulkTrash } from "../../../prefill-notes/apps/notes-web/src/suite/trash.ts";
import { boolFlag, CliError, flag, hasFlag, parseCliArgs, requirePositional } from "../args.ts";
import { MAX_EXTERNAL_FILE_BYTES, MAX_INLINE_FILE_BYTES, PrefillClient, type DecryptedRecord, type Source } from "../client.ts";
import { guessMime } from "../mime.ts";

export type DriveData = {
  type: "docs" | "sheets" | "folder" | "file" | "image";
  name: string;
  created: number;
  updated?: number;
  parent?: string;
  star?: boolean;
  driveTrash?: number;
  body?: string;
  document?: JSONContent;
  tabs?: { name: string; cells: Record<string, string> }[];
  ironcalc?: string;
  links?: string[];
  mime?: string;
  data?: string;
  size?: number;
  ext?: boolean;
  icon?: string;
  color?: string;
  docStyle?: string;
  goal?: number;
};

export type DriveItem = {
  id: string;
  version: number;
  source: Source;
  data: DriveData;
};

const DRIVE_TYPES = new Set(["docs", "sheets", "folder", "file", "image"]);

export function driveCategory(data: DriveData): "record" | "file" | "trash" {
  if (data.driveTrash) return "trash";
  if (data.type === "file" || data.type === "image") return "file";
  return "record";
}

export async function loadDriveItems(client: PrefillClient, sources: Source[] = ["drive"]): Promise<DriveItem[]> {
  const items: DriveItem[] = [];
  for (const source of sources) {
    const rows = await client.listRecords<Record<string, unknown>>(source);
    for (const r of rows) {
      if ("fromDrive" in r.data) continue;
      const type = r.data.type;
      if (typeof type !== "string" || !DRIVE_TYPES.has(type)) continue;
      const d = r.data as unknown as DriveData;
      if (d.type === "image") {
        d.name ||= `Drawing image ${r.id.slice(0, 6)}`;
        d.mime ||= d.data?.match(/^data:([^;]+)/)?.[1] || "image/png";
      }
      items.push({ id: r.id, version: r.version, source, data: d });
    }
  }
  items.sort((a, b) => (b.data.updated ?? b.data.created ?? 0) - (a.data.updated ?? a.data.created ?? 0));
  return items;
}

export async function downloadDriveItemBytes(client: PrefillClient, item: DriveItem): Promise<Uint8Array> {
  if (item.data.driveTrash) {
    throw new CliError("item_in_trash", `Item ${item.id} is in trash. Restore it before downloading.`);
  }
  if (item.data.ext) {
    return client.downloadBlob(item.source, item.id);
  }
  const raw = (item.data.data ?? "").split(",").pop() ?? "";
  return new Uint8Array(Buffer.from(raw, "base64"));
}

export async function uploadDriveFile(
  client: PrefillClient,
  filePath: string,
  opts?: { name?: string; parent?: string; mime?: string },
): Promise<DriveItem> {
  const bytes = new Uint8Array(await readFile(filePath));
  const name = opts?.name ?? basename(filePath);
  const mime = opts?.mime ?? guessMime(name);
  const id = randomUUID();
  const now = Date.now();
  const info = await client.blobsInfo("drive");

  let data: DriveData;
  if (info.enabled) {
    const limit = Math.min(MAX_EXTERNAL_FILE_BYTES, info.max_bytes || MAX_EXTERNAL_FILE_BYTES);
    if (bytes.length > limit) {
      throw new CliError("file_too_large", `File size (${bytes.length}) exceeds storage limit (${limit} bytes).`);
    }
    await client.uploadBlob("drive", id, bytes);
    data = {
      type: "file",
      name,
      mime,
      size: bytes.length,
      ext: true,
      data: "",
      created: now,
      updated: now,
      ...(opts?.parent ? { parent: opts.parent } : {}),
    };
  } else {
    if (bytes.length > MAX_INLINE_FILE_BYTES) {
      throw new CliError("file_too_large", `File size (${bytes.length}) exceeds inline limit (${MAX_INLINE_FILE_BYTES} bytes).`);
    }
    data = {
      type: "file",
      name,
      mime,
      size: bytes.length,
      data: Buffer.from(bytes).toString("base64"),
      created: now,
      updated: now,
      ...(opts?.parent ? { parent: opts.parent } : {}),
    };
  }

  try {
    const written = await client.putRecord("drive", id, 0, data, "file");
    return { id, version: written.version, source: "drive", data };
  } catch (err) {
    if (data.ext) await client.deleteBlob("drive", id).catch(() => {});
    throw err;
  }
}

function summarizeItem(item: DriveItem) {
  return {
    id: item.id,
    version: item.version,
    source: item.source,
    type: item.data.type,
    name: item.data.name,
    parent: item.data.parent ?? "",
    mime: item.data.mime ?? null,
    size: item.data.size ?? null,
    ext: Boolean(item.data.ext),
    star: Boolean(item.data.star),
    trashedAt: item.data.driveTrash ?? null,
    created: item.data.created,
    updated: item.data.updated ?? item.data.created,
  };
}

export async function runDrive(client: PrefillClient, argv: string[]): Promise<unknown> {
  const [sub = "list", ...rest] = argv;
  const parsed = parseCliArgs(rest, ["starred", "trash", "all-sources", "public"]);

  switch (sub) {
    case "list": {
      const sources: Source[] = hasFlag(parsed, "all-sources") ? ["drive", "notes", "journal", "tasks"] : ["drive"];
      let items = await loadDriveItems(client, sources);
      const showTrash = hasFlag(parsed, "trash");
      const parent = flag(parsed, "parent");
      const type = flag(parsed, "type");
      const starred = boolFlag(parsed, "starred");
      const search = flag(parsed, "search")?.toLowerCase();

      items = items.filter((i) => (showTrash ? Boolean(i.data.driveTrash) : !i.data.driveTrash));
      if (parent !== undefined) {
        const want = parent === "/" || parent === "root" ? "" : parent;
        items = items.filter((i) => (i.data.parent ?? "") === want);
      }
      if (type) items = items.filter((i) => i.data.type === type);
      if (starred !== undefined) items = items.filter((i) => Boolean(i.data.star) === starred);
      if (search) items = items.filter((i) => i.data.name.toLowerCase().includes(search));

      return { ok: true, count: items.length, items: items.map(summarizeItem) };
    }

    case "get": {
      const id = requirePositional(parsed, 0, "id");
      const sources: Source[] = hasFlag(parsed, "all-sources") ? ["drive", "notes", "journal", "tasks"] : ["drive"];
      const items = await loadDriveItems(client, sources);
      const item = items.find((i) => i.id === id);
      if (!item) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      return { ok: true, item: summarizeItem(item) };
    }

    case "mkdir": {
      const name = requirePositional(parsed, 0, "name");
      const parent = flag(parsed, "parent") ?? "";
      const icon = flag(parsed, "icon");
      const color = flag(parsed, "color");
      const id = randomUUID();
      const now = Date.now();
      const data: DriveData = {
        type: "folder",
        name,
        created: now,
        updated: now,
        ...(parent ? { parent } : {}),
        ...(icon ? { icon } : {}),
        ...(color ? { color } : {}),
      };
      const written = await client.putRecord("drive", id, 0, data, "record");
      return { ok: true, action: "mkdir", folder: summarizeItem({ id, version: written.version, source: "drive", data }) };
    }

    case "upload": {
      const filePath = requirePositional(parsed, 0, "filePath");
      const item = await uploadDriveFile(client, filePath, {
        name: flag(parsed, "name"),
        parent: flag(parsed, "parent"),
        mime: flag(parsed, "mime"),
      });
      return { ok: true, action: "upload", item: summarizeItem(item) };
    }

    case "download": {
      const id = requirePositional(parsed, 0, "id");
      const outPath = requirePositional(parsed, 1, "outPath");
      const items = await loadDriveItems(client, ["drive", "notes", "journal", "tasks"]);
      const item = items.find((i) => i.id === id);
      if (!item) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      if (item.data.type !== "file" && item.data.type !== "image") {
        throw new CliError("not_a_file", `Item ${id} is type "${item.data.type}", not a downloadable file.`);
      }
      const bytes = await downloadDriveItemBytes(client, item);
      if (outPath === "-") {
        process.stdout.write(bytes);
        return { __rawStdoutWritten: true };
      }
      await writeFile(outPath, bytes);
      return { ok: true, action: "download", id: item.id, name: item.data.name, bytes: bytes.length, outPath };
    }

    case "rename": {
      const id = requirePositional(parsed, 0, "id");
      const name = requirePositional(parsed, 1, "name");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      const next: DriveData = { ...rec.data, name, updated: Date.now() };
      const written = await client.putRecord("drive", id, rec.version, next, driveCategory(next));
      return { ok: true, action: "rename", item: summarizeItem({ id, version: written.version, source: "drive", data: next }) };
    }

    case "move": {
      const id = requirePositional(parsed, 0, "id");
      const rawTarget = requirePositional(parsed, 1, "parentId");
      const target = rawTarget === "/" || rawTarget === "root" ? "" : rawTarget;
      const items = await loadDriveItems(client, ["drive"]);
      const item = items.find((i) => i.id === id);
      if (!item) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      if (target) {
        const targetFolder = items.find((i) => i.id === target && i.data.type === "folder" && !i.data.driveTrash);
        if (!targetFolder) throw new CliError("not_found", `Target folder not found: ${target}`, { status: 404 });
      }
      const nodes = items.map((i) => ({ id: i.id, type: i.data.type, parent: i.data.parent ?? "" }));
      if (moveWouldCycle(nodes, new Set([id]), target)) {
        throw new CliError("invalid_move", "Cannot move a folder into itself or one of its descendants.");
      }
      const next: DriveData = { ...item.data, parent: target || undefined, updated: Date.now() };
      const written = await client.putRecord("drive", id, item.version, next, driveCategory(next));
      return { ok: true, action: "move", item: summarizeItem({ id, version: written.version, source: "drive", data: next }) };
    }

    case "star":
    case "unstar": {
      const id = requirePositional(parsed, 0, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      const star = sub === "star";
      const next: DriveData = { ...rec.data, star: star || undefined, updated: Date.now() };
      const written = await client.putRecord("drive", id, rec.version, next, driveCategory(next));
      return { ok: true, action: sub, item: summarizeItem({ id, version: written.version, source: "drive", data: next }) };
    }

    case "trash": {
      const id = requirePositional(parsed, 0, "id");
      const items = await loadDriveItems(client, ["drive"]);
      const item = items.find((i) => i.id === id);
      if (!item) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      const plan = planBulkTrash(items, [item]);
      if (plan.blocked.length > 0) {
        throw new CliError("folder_not_empty", `Folder "${item.data.name}" is not empty. Move or trash its children first.`);
      }
      const next: DriveData = { ...item.data, driveTrash: Date.now() };
      const written = await client.putRecord("drive", id, item.version, next, "trash");
      return { ok: true, action: "trash", id, version: written.version };
    }

    case "restore": {
      const id = requirePositional(parsed, 0, "id");
      const rec = await client.getRecord<DriveData>("drive", id);
      if (!rec) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      const next: DriveData = { ...rec.data };
      delete next.driveTrash;
      const written = await client.putRecord("drive", id, rec.version, next, driveCategory(next));
      return { ok: true, action: "restore", id, version: written.version };
    }

    case "delete": {
      const id = requirePositional(parsed, 0, "id");
      const rec: DecryptedRecord<DriveData> | null = await client.getRecord<DriveData>("drive", id);
      if (!rec) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
      await client.deleteRecord("drive", id, rec.version);
      if (rec.data.ext) await client.deleteBlob("drive", id);
      return { ok: true, action: "delete", id };
    }

    case "share": {
      const action = parsed.positionals[0] ?? "list";
      if (action === "list") {
        const shares = await client.listShares("drive");
        return { ok: true, shares };
      }
      if (action === "create") {
        const id = requirePositional(parsed, 1, "id");
        const rec = await client.getRecord<DriveData>("drive", id);
        if (!rec) throw new CliError("not_found", `Drive item not found: ${id}`, { status: 404 });
        const isPublic = hasFlag(parsed, "public");
        let payload: Record<string, unknown>;
        if (rec.data.type === "docs") {
          payload = { kind: "docs", name: rec.data.name, document: rec.data.document, body: rec.data.body, updated: rec.data.updated };
        } else if (rec.data.type === "sheets") {
          payload = { kind: "sheets", name: rec.data.name, ironcalc: rec.data.ironcalc, tabs: rec.data.tabs, updated: rec.data.updated };
        } else if (rec.data.type === "file" || rec.data.type === "image") {
          const bytes = await downloadDriveItemBytes(client, { id, version: rec.version, source: "drive", data: rec.data });
          if (bytes.length > MAX_INLINE_FILE_BYTES) {
            throw new CliError("file_too_large", "Files larger than 25 MiB cannot be shared as snapshots.");
          }
          payload = {
            kind: "file",
            name: rec.data.name,
            mime: rec.data.mime ?? "application/octet-stream",
            size: bytes.length,
            data: Buffer.from(bytes).toString("base64"),
            updated: rec.data.updated,
          };
        } else {
          throw new CliError("unsupported_share", `Cannot share item of type "${rec.data.type}".`);
        }
        const sealed = await client.vault.createShare(id, payload);
        const share = await client.createShare("drive", {
          token: sealed.token,
          item_id: id,
          public: isPublic,
          owner_key: sealed.ownerKey,
          ciphertext: sealed.ciphertext,
        });
        const url = isPublic ? `${client.baseUrl}/drive/s/${share.token}#k=${sealed.key}` : `${client.baseUrl}/drive/s/${share.token}`;
        return { ok: true, action: "share:create", share, url };
      }
      if (action === "delete") {
        const shareId = requirePositional(parsed, 1, "shareId");
        await client.deleteShare("drive", shareId);
        return { ok: true, action: "share:delete", shareId };
      }
      throw new CliError("unknown_command", `Unknown share action: ${action}`);
    }

    default:
      throw new CliError(
        "unknown_command",
        `Unknown drive subcommand: ${sub}. Expected list, get, mkdir, upload, download, rename, move, star, unstar, trash, restore, delete, share.`,
      );
  }
}
