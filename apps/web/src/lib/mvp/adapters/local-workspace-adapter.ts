import { createJsonFileStore } from '../../local-json-store.ts';
import { deleteBlob, deleteBlobsBatch } from '../blob-store.ts';
import {
  cleanupLocalDropLinksForItems,
  cleanupLocalDropLinksForWorkspace,
} from '../drop-link-store.ts';
import {
  getWorkspaceLimits,
  type DeviceRecord,
  type FeedItemRecord,
  type WorkspaceRecord,
} from '../constants.ts';
import {
  buildNewDevice,
  buildNewWorkspace,
  buildPlanPatch,
  buildWrappedKeyPatch,
  checkQuotaAndBuildItem,
  findMatchingDevice,
  generatePairCode,
  isExpired,
  MAX_CONCURRENT_MULTIPART_UPLOADS,
  normalizeClientIds,
  parseWrappedKeyRow,
  RESERVATION_TTL_MS,
  resolveMatchedDeviceClientIdUpdate,
  type WorkspaceWrappedKeyRow,
} from '../workspace-domain.ts';
import type {
  AddFeedItemInput,
  AddFeedItemResult,
  ItemBlobKeyResult,
  ItemBlobKeysBatchResult,
  PairDeviceResult,
  RemoveDeviceResult,
  RenameDeviceResult,
  ReplaceDeviceResult,
  ReserveUploadResult,
  ResolveUserWorkspaceResult,
  SetWorkspacePlanInput,
  UpdateFeedItemInput,
  WorkspaceQuotaSummary,
  WorkspaceRepository,
  WorkspaceStateSnapshot,
} from './workspace-repository.types.ts';

interface UploadSessionRecord {
  blob_key: string;
  workspace_id: string;
  device_id: string;
  upload_id: string;
  size_bytes: number;
  total_parts: number;
  created_at: string;
}

interface LocalMvpData {
  workspaces: WorkspaceRecord[];
  devices: DeviceRecord[];
  items: FeedItemRecord[];
  uploadSessions?: UploadSessionRecord[];
}

const localMvpStore = createJsonFileStore<LocalMvpData>({
  filename: 'mvp.json',
  envDirVar: 'LYGA_MVP_DIR',
  defaultValue: () => ({ workspaces: [], devices: [], items: [] }),
});

export class LocalJsonWorkspaceAdapter implements WorkspaceRepository {
  async createWorkspaceWithDevice(
    deviceLabel: string,
    userId?: string,
    clientInstanceId?: string
  ): Promise<{ workspace: WorkspaceRecord; device: DeviceRecord }> {
    const workspace = buildNewWorkspace(userId);
    const device = buildNewDevice({
      workspaceId: workspace.id,
      label: deviceLabel,
      existingDevices: [],
      clientInstanceId,
      preferredColorSlot: 0,
      nowIso: workspace.created_at,
    });
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      data.workspaces.push(workspace);
      data.devices.push(device);
      await localMvpStore.write(data);
      return { workspace, device };
    });
  }

  async resolveOrAttachUserWorkspace(
    userId: string,
    deviceLabel: string,
    existingDeviceId?: string,
    clientInstanceId?: string | readonly string[]
  ): Promise<ResolveUserWorkspaceResult> {
    const label = deviceLabel.slice(0, 40) || 'Desktop Browser';
    const reuseId = existingDeviceId?.trim();
    const clientIds = normalizeClientIds(clientInstanceId);
    const clientId = clientIds[0];

    const localOutcome = await localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.user_id === userId);
      if (!ws) return null;
      const devs = data.devices.filter((d) => d.workspace_id === ws.id);
      const matched = findMatchingDevice(devs, reuseId, clientIds);
      if (matched) {
        matched.last_seen_at = new Date().toISOString();
        const nextClientId = resolveMatchedDeviceClientIdUpdate(matched, devs, reuseId, clientId);
        if (nextClientId) {
          matched.client_instance_id = nextClientId;
        }
        await localMvpStore.write(data);
        return { ok: true as const, workspaceId: ws.id, deviceId: matched.id };
      }
      if (devs.length < ws.max_devices) {
        const dev = buildNewDevice({
          workspaceId: ws.id,
          label,
          existingDevices: devs,
          clientInstanceId: clientId,
        });
        data.devices.push(dev);
        await localMvpStore.write(data);
        return { ok: true as const, workspaceId: ws.id, deviceId: dev.id };
      }
      return { ok: false as const, workspace: ws, devices: devs };
    });

    if (localOutcome) {
      if (!localOutcome.ok) {
        return {
          ok: false,
          reason: 'device_limit',
          workspace: localOutcome.workspace,
          devices: localOutcome.devices,
        };
      }
      const state = await this.getWorkspaceState(localOutcome.workspaceId, localOutcome.deviceId);
      if (state) {
        const dev = state.devices.find((d) => d.id === localOutcome.deviceId);
        return {
          ok: true,
          ...state,
          deviceId: localOutcome.deviceId,
          clientInstanceId: dev?.client_instance_id ?? clientId,
        };
      }
    }

    const { workspace, device } = await this.createWorkspaceWithDevice(label, userId, clientId);
    return {
      ok: true,
      workspace,
      devices: [device],
      items: [],
      usedBytes: 0,
      deviceId: device.id,
      clientInstanceId: device.client_instance_id ?? clientId,
    };
  }

  async replaceWorkspaceDeviceForUser(
    userId: string,
    replaceDeviceId: string,
    deviceLabel: string,
    clientInstanceId?: string | readonly string[]
  ): Promise<ReplaceDeviceResult> {
    const now = new Date().toISOString();
    const label = deviceLabel.slice(0, 40) || 'Desktop Browser';
    const clientIds = normalizeClientIds(clientInstanceId);
    const clientId = clientIds[0];

    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.user_id === userId);
      if (!ws) return { ok: false, reason: 'not_found' };
      const devs = data.devices.filter((d) => d.workspace_id === ws.id);

      const existingForClient =
        clientIds.length > 0
          ? findMatchingDevice(
              devs.filter((d) => d.id !== replaceDeviceId),
              undefined,
              clientIds
            )
          : undefined;
      if (existingForClient) {
        existingForClient.last_seen_at = now;
        await localMvpStore.write(data);
        return {
          ok: true,
          workspace: ws,
          devices: devs,
          deviceId: existingForClient.id,
          clientInstanceId: existingForClient.client_instance_id ?? clientId,
        };
      }

      const target = devs.find((d) => d.id === replaceDeviceId);
      if (!target) return { ok: false, reason: 'not_found' };

      const remaining = devs.filter((d) => d.id !== replaceDeviceId);
      data.devices = data.devices.filter(
        (d) => !(d.id === replaceDeviceId && d.workspace_id === ws.id)
      );
      ws.pair_code = generatePairCode();
      const created = buildNewDevice({
        workspaceId: ws.id,
        label,
        existingDevices: remaining,
        clientInstanceId: clientId,
        preferredColorSlot: target.color_slot,
        nowIso: now,
      });
      data.devices.push(created);
      await localMvpStore.write(data);
      return {
        ok: true,
        workspace: ws,
        devices: [...remaining, created],
        deviceId: created.id,
        clientInstanceId: created.client_instance_id ?? clientId,
      };
    });
  }

  async getWorkspaceState(workspaceId: string, deviceId: string): Promise<WorkspaceStateSnapshot | null> {
    const nowMs = Date.now();
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const workspace = data.workspaces.find((w) => w.id === workspaceId);
      if (!workspace) return null;

      const devices = data.devices.filter((d) => d.workspace_id === workspaceId);
      if (!devices.some((d) => d.id === deviceId)) return null;

      const expiredItems = data.items.filter(
        (it) => it.workspace_id === workspaceId && isExpired(it, nowMs)
      );
      if (expiredItems.length > 0) {
        const expiredIds = expiredItems.map((e) => e.id);
        const dropBlobKeys = await cleanupLocalDropLinksForItems(workspaceId, expiredIds).catch(
          () => []
        );
        const blobKeys = [
          ...expiredItems.map((e) => e.blob_key).filter((k): k is string => Boolean(k)),
          ...dropBlobKeys,
        ];
        if (blobKeys.length > 0) {
          await deleteBlobsBatch(blobKeys).catch(() => undefined);
        }
        data.items = data.items.filter(
          (it) => it.workspace_id !== workspaceId || !isExpired(it, nowMs)
        );
        await localMvpStore.write(data);
      }

      const items = data.items
        .filter((it) => it.workspace_id === workspaceId)
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
      const usedBytes = items.reduce((sum, it) => sum + Number(it.size_bytes || 0), 0);
      return { workspace, devices, items, usedBytes };
    });
  }

  async verifyWorkspaceDevice(workspaceId: string, deviceId: string): Promise<boolean> {
    const data = await localMvpStore.read();
    return data.devices.some((d) => d.id === deviceId && d.workspace_id === workspaceId);
  }

  async getItemBlobKeyForDevice(
    workspaceId: string,
    deviceId: string,
    itemId: string
  ): Promise<ItemBlobKeyResult> {
    const data = await localMvpStore.read();
    const hasDevice = data.devices.some(
      (d) => d.id === deviceId && d.workspace_id === workspaceId
    );
    if (!hasDevice) return { ok: false, reason: 'unauthorized' };
    const item = data.items.find((it) => it.id === itemId && it.workspace_id === workspaceId);
    if (!item || !item.blob_key || isExpired(item, Date.now())) {
      return { ok: false, reason: 'not_found' };
    }
    return { ok: true, blobKey: item.blob_key };
  }

  async getItemBlobKeysForDevice(
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ): Promise<ItemBlobKeysBatchResult> {
    const data = await localMvpStore.read();
    const hasDevice = data.devices.some(
      (d) => d.id === deviceId && d.workspace_id === workspaceId
    );
    if (!hasDevice) return { ok: false, reason: 'unauthorized' };
    if (itemIds.length === 0) return { ok: true, blobKeys: {} };

    const wanted = new Set(itemIds);
    const nowMs = Date.now();
    const blobKeys: Record<string, string> = {};
    for (const item of data.items) {
      if (
        item.workspace_id === workspaceId &&
        wanted.has(item.id) &&
        item.blob_key &&
        !isExpired(item, nowMs)
      ) {
        blobKeys[item.id] = item.blob_key;
      }
    }
    return { ok: true, blobKeys };
  }

  async getWorkspaceQuotaSummary(
    workspaceId: string,
    deviceId: string
  ): Promise<WorkspaceQuotaSummary> {
    const nowMs = Date.now();
    const data = await localMvpStore.read();
    const ws = data.workspaces.find((w) => w.id === workspaceId);
    const hasDevice = data.devices.some(
      (d) => d.id === deviceId && d.workspace_id === workspaceId
    );
    if (!ws || !hasDevice) return { ok: false, reason: 'unauthorized' };
    const usedBytes = data.items
      .filter((it) => it.workspace_id === workspaceId && !isExpired(it, nowMs))
      .reduce((sum, it) => sum + Number(it.size_bytes || 0), 0);
    return {
      ok: true,
      workspace: {
        id: ws.id,
        plan: ws.plan,
        storage_limit_bytes: ws.storage_limit_bytes,
        max_devices: ws.max_devices,
      },
      usedBytes,
    };
  }

  async pairDeviceByCode(
    pairCode: string,
    deviceLabel: string,
    existingDeviceId?: string | readonly string[],
    clientInstanceId?: string | readonly string[]
  ): Promise<PairDeviceResult> {
    const code = pairCode.trim().toUpperCase();
    const now = new Date().toISOString();
    const label = deviceLabel.slice(0, 40) || 'Phone Browser';
    const reuseIds = normalizeClientIds(existingDeviceId);
    const clientIds = normalizeClientIds(clientInstanceId);
    const clientId = clientIds[0];

    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const workspace = data.workspaces.find((w) => w.pair_code === code);
      if (!workspace) return { ok: false, reason: 'not_found' };

      const existingDevices = data.devices.filter((d) => d.workspace_id === workspace.id);
      const existing = findMatchingDevice(existingDevices, reuseIds, clientIds);

      if (existing) {
        existing.last_seen_at = now;
        const nextClientId = resolveMatchedDeviceClientIdUpdate(
          existing,
          existingDevices,
          reuseIds,
          clientId
        );
        if (nextClientId) {
          existing.client_instance_id = nextClientId;
        }
        await localMvpStore.write(data);
        return { ok: true, workspace, device: existing };
      }

      if (existingDevices.length >= workspace.max_devices) {
        return { ok: false, reason: 'device_limit' };
      }

      const device = buildNewDevice({
        workspaceId: workspace.id,
        label,
        existingDevices,
        clientInstanceId: clientId,
        nowIso: now,
      });
      data.devices.push(device);
      await localMvpStore.write(data);
      return { ok: true, workspace, device };
    });
  }

  async addFeedItem(input: AddFeedItemInput): Promise<AddFeedItemResult> {
    const now = new Date();
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.id === input.workspaceId);
      const dev = data.devices.find(
        (d) => d.id === input.deviceId && d.workspace_id === input.workspaceId
      );
      if (!ws || !dev) return { ok: false, reason: 'unauthorized' };

      const nowMs = now.getTime();
      const usedBytes = data.items
        .filter(
          (it) =>
            it.workspace_id === input.workspaceId &&
            (!it.expires_at || Date.parse(it.expires_at) > nowMs)
        )
        .reduce((acc, it) => acc + Number(it.size_bytes || 0), 0);

      const built = checkQuotaAndBuildItem({
        workspace: ws,
        usedBytes,
        kind: input.kind,
        encryptedMeta: input.encryptedMeta,
        encryptedBody: input.encryptedBody,
        blobKey: input.blobKey,
        sizeBytes: input.sizeBytes,
        chunkCount: input.chunkCount,
        now,
      });
      if (!built.ok) return built;

      data.items.push(built.item);
      await localMvpStore.write(data);
      return built;
    });
  }

  async removeFeedItem(workspaceId: string, deviceId: string, itemId: string): Promise<boolean> {
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const hasDevice = data.devices.some(
        (d) => d.id === deviceId && d.workspace_id === workspaceId
      );
      if (!hasDevice) return false;
      const target = data.items.find((it) => it.id === itemId && it.workspace_id === workspaceId);
      if (!target) return false;
      const dropBlobKeys = await cleanupLocalDropLinksForItems(workspaceId, [itemId]).catch(
        () => []
      );
      const allBlobKeys = [
        ...(target.blob_key ? [target.blob_key] : []),
        ...dropBlobKeys,
      ];
      if (allBlobKeys.length === 1) {
        await deleteBlob(allBlobKeys[0]).catch(() => undefined);
      } else if (allBlobKeys.length > 1) {
        await deleteBlobsBatch(allBlobKeys).catch(() => undefined);
      }
      data.items = data.items.filter((it) => !(it.id === itemId && it.workspace_id === workspaceId));
      await localMvpStore.write(data);
      return true;
    });
  }

  async removeFeedItemsBatch(
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ): Promise<number> {
    const ids = Array.from(new Set(itemIds.map((id) => id.trim()).filter(Boolean)));
    if (ids.length === 0) return 0;

    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const hasDevice = data.devices.some(
        (d) => d.id === deviceId && d.workspace_id === workspaceId
      );
      if (!hasDevice) return 0;
      const idSet = new Set(ids);
      const targets = data.items.filter(
        (it) => it.workspace_id === workspaceId && idSet.has(it.id)
      );
      if (targets.length === 0) return 0;

      const foundIds = targets.map((t) => t.id);
      const dropBlobKeys = await cleanupLocalDropLinksForItems(workspaceId, foundIds).catch(
        () => []
      );
      const blobKeys = [
        ...targets.map((t) => t.blob_key).filter((k): k is string => Boolean(k)),
        ...dropBlobKeys,
      ];
      if (blobKeys.length > 0) {
        await deleteBlobsBatch(blobKeys).catch(() => undefined);
      }

      data.items = data.items.filter(
        (it) => !(it.workspace_id === workspaceId && idSet.has(it.id))
      );
      await localMvpStore.write(data);
      return targets.length;
    });
  }

  async updateFeedItem(input: UpdateFeedItemInput): Promise<FeedItemRecord | null> {
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const hasDevice = data.devices.some(
        (d) => d.id === input.deviceId && d.workspace_id === input.workspaceId
      );
      if (!hasDevice) return null;
      const target = data.items.find(
        (it) => it.id === input.itemId && it.workspace_id === input.workspaceId
      );
      if (!target) return null;
      const updated: FeedItemRecord = {
        ...target,
        kind: input.kind,
        encrypted_meta: input.encryptedMeta,
        encrypted_body: input.encryptedBody,
      };
      data.items = data.items.map((it) =>
        it.id === input.itemId && it.workspace_id === input.workspaceId ? updated : it
      );
      await localMvpStore.write(data);
      return updated;
    });
  }

  async removeWorkspaceDevice(
    workspaceId: string,
    requesterDeviceId: string,
    targetDeviceId: string,
    options?: { allowLastDevice?: boolean }
  ): Promise<RemoveDeviceResult> {
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.id === workspaceId);
      const wsDevices = data.devices.filter((d) => d.workspace_id === workspaceId);
      if (!wsDevices.some((d) => d.id === requesterDeviceId)) {
        return { ok: false, reason: 'unauthorized' };
      }
      if (!wsDevices.some((d) => d.id === targetDeviceId)) {
        return { ok: false, reason: 'not_found' };
      }
      if (wsDevices.length <= 1 && !(options?.allowLastDevice === true && Boolean(ws?.user_id))) {
        return { ok: false, reason: 'last_device' };
      }

      data.devices = data.devices.filter(
        (d) => !(d.id === targetDeviceId && d.workspace_id === workspaceId)
      );
      const nextPairCode = generatePairCode();
      if (ws) {
        ws.pair_code = nextPairCode;
      }
      await localMvpStore.write(data);
      return { ok: true, pairCode: nextPairCode };
    });
  }

  async renameWorkspaceDevice(
    workspaceId: string,
    requesterDeviceId: string,
    targetDeviceId: string,
    label: string
  ): Promise<RenameDeviceResult> {
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const hasRequester = data.devices.some(
        (d) => d.id === requesterDeviceId && d.workspace_id === workspaceId
      );
      if (!hasRequester) return { ok: false, reason: 'unauthorized' as const };
      const target = data.devices.find(
        (d) => d.id === targetDeviceId && d.workspace_id === workspaceId
      );
      if (!target) return { ok: false, reason: 'not_found' as const };
      target.label = label;
      await localMvpStore.write(data);
      return { ok: true, label };
    });
  }

  async clearWorkspaceFeed(workspaceId: string, deviceId: string): Promise<boolean> {
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const hasDevice = data.devices.some(
        (d) => d.id === deviceId && d.workspace_id === workspaceId
      );
      if (!hasDevice) return false;
      const dropBlobKeys = await cleanupLocalDropLinksForWorkspace(workspaceId).catch(() => []);
      const clearBlobKeys = [
        ...data.items
          .filter((it) => it.workspace_id === workspaceId && Boolean(it.blob_key))
          .map((it) => it.blob_key as string),
        ...dropBlobKeys,
      ];
      if (clearBlobKeys.length > 0) {
        await deleteBlobsBatch(clearBlobKeys).catch(() => undefined);
      }
      data.items = data.items.filter((it) => it.workspace_id !== workspaceId);
      await localMvpStore.write(data);
      return true;
    });
  }

  async deleteWorkspaceAndAccount(
    workspaceId: string,
    deviceId: string,
    userId?: string | null
  ): Promise<boolean> {
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.id === workspaceId);
      const hasDevice = data.devices.some(
        (d) => d.id === deviceId && d.workspace_id === workspaceId
      );
      if (!ws || !hasDevice) return false;
      if (userId && ws.user_id !== userId) return false;

      const dropBlobKeys = await cleanupLocalDropLinksForWorkspace(workspaceId).catch(() => []);
      const blobKeys = [
        ...data.items
          .filter((it) => it.workspace_id === workspaceId && Boolean(it.blob_key))
          .map((it) => it.blob_key as string),
        ...dropBlobKeys,
      ];
      if (blobKeys.length > 0) {
        await deleteBlobsBatch(blobKeys).catch(() => undefined);
      }

      data.items = data.items.filter((it) => it.workspace_id !== workspaceId);
      data.devices = data.devices.filter((d) => d.workspace_id !== workspaceId);
      data.workspaces = data.workspaces.filter((w) => w.id !== workspaceId);
      await localMvpStore.write(data);
      return true;
    });
  }

  async reserveUploadQuota(
    workspaceId: string,
    deviceId: string,
    blobKey: string,
    uploadId: string,
    sizeBytes: number,
    totalParts: number
  ): Promise<ReserveUploadResult> {
    const nowIso = new Date().toISOString();
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.id === workspaceId);
      const dev = data.devices.find(
        (d) => d.id === deviceId && d.workspace_id === workspaceId
      );
      if (!ws || !dev) return { ok: false, reason: 'unauthorized' };

      const limits = getWorkspaceLimits(ws);
      if (sizeBytes > limits.maxFileBytes) {
        return { ok: false, reason: 'file_too_large' };
      }

      const cutoffMs = Date.now() - RESERVATION_TTL_MS;
      const allSessions = (data.uploadSessions ?? []).filter(
        (s) => Date.parse(s.created_at) >= cutoffMs
      );
      const wsSessions = allSessions.filter((s) => s.workspace_id === workspaceId);
      if (wsSessions.length >= MAX_CONCURRENT_MULTIPART_UPLOADS) {
        return { ok: false, reason: 'too_many_uploads' };
      }

      const nowMs = Date.now();
      const usedBytes = data.items
        .filter(
          (it) =>
            it.workspace_id === workspaceId &&
            (!it.expires_at || Date.parse(it.expires_at) > nowMs)
        )
        .reduce((sum, it) => sum + it.size_bytes, 0);
      const reserved = wsSessions.reduce((sum, s) => sum + s.size_bytes, 0);

      if (usedBytes + reserved + sizeBytes > ws.storage_limit_bytes) {
        return { ok: false, reason: 'storage_full' };
      }

      allSessions.push({
        blob_key: blobKey,
        workspace_id: workspaceId,
        device_id: deviceId,
        upload_id: uploadId,
        size_bytes: sizeBytes,
        total_parts: totalParts,
        created_at: nowIso,
      });
      data.uploadSessions = allSessions;
      await localMvpStore.write(data);
      return { ok: true };
    });
  }

  async verifyUploadSession(
    workspaceId: string,
    blobKey: string,
    uploadId: string
  ): Promise<{ ok: true; totalParts: number; sizeBytes: number } | { ok: false }> {
    const data = await localMvpStore.read();
    const row = (data.uploadSessions ?? []).find(
      (s) =>
        s.blob_key === blobKey &&
        s.workspace_id === workspaceId &&
        s.upload_id === uploadId
    );
    if (!row) return { ok: false };
    return { ok: true, totalParts: row.total_parts, sizeBytes: row.size_bytes };
  }

  async releaseUploadQuota(workspaceId: string, blobKey: string): Promise<void> {
    await localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      if (!data.uploadSessions) return;
      data.uploadSessions = data.uploadSessions.filter(
        (s) => !(s.blob_key === blobKey && s.workspace_id === workspaceId)
      );
      await localMvpStore.write(data);
    });
  }

  async setWorkspacePlan(workspaceId: string, input: SetWorkspacePlanInput): Promise<boolean> {
    const patch = buildPlanPatch(input);
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.id === workspaceId);
      if (!ws) return false;
      Object.assign(ws, patch);
      await localMvpStore.write(data);
      return true;
    });
  }

  async findWorkspaceByStripeCustomerId(customerId: string): Promise<WorkspaceRecord | null> {
    const data = await localMvpStore.read();
    return data.workspaces.find((w) => w.stripe_customer_id === customerId) ?? null;
  }

  async getWorkspaceWrappedKey(workspaceId: string): Promise<WorkspaceWrappedKeyRow | null> {
    const data = await localMvpStore.read();
    const ws = data.workspaces.find((w) => w.id === workspaceId);
    return parseWrappedKeyRow(ws);
  }

  async getWorkspaceOwnerUserId(workspaceId: string): Promise<string | null | undefined> {
    const data = await localMvpStore.read();
    const ws = data.workspaces.find((w) => w.id === workspaceId);
    if (!ws) return undefined;
    return ws.user_id ?? null;
  }

  async saveWorkspaceWrappedKey(
    workspaceId: string,
    input: WorkspaceWrappedKeyRow,
    options?: { allowRotate?: boolean }
  ): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'fingerprint_mismatch' }> {
    const allowRotate = options?.allowRotate === true;
    const patch = buildWrappedKeyPatch(input);
    return localMvpStore.withLock(async () => {
      const data = await localMvpStore.read();
      const ws = data.workspaces.find((w) => w.id === workspaceId);
      if (!ws) return { ok: false, reason: 'not_found' };
      if (
        !allowRotate &&
        ws.wrapped_wmk &&
        ws.wmk_fingerprint &&
        ws.wmk_fingerprint !== input.fingerprint
      ) {
        return { ok: false, reason: 'fingerprint_mismatch' };
      }
      Object.assign(ws, patch);
      await localMvpStore.write(data);
      return { ok: true };
    });
  }
}
