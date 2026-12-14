import type { SupabaseClient } from '@supabase/supabase-js';
import { deleteBlob, deleteBlobsBatch } from '../blob-store.ts';
import { collectOwnedDropBlobKeysForSupabase } from '../drop-link-store.ts';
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
  resolveMatchedDeviceClientIdUpdate,
  generatePairCode,
  isExpired,
  MAX_CONCURRENT_MULTIPART_UPLOADS,
  normalizeClientIds,
  parseWrappedKeyRow,
  RESERVATION_TTL_MS,
  runBackground,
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

export class SupabaseWorkspaceAdapter implements WorkspaceRepository {
  private readonly supabase: SupabaseClient;

  constructor(supabase: SupabaseClient) {
    this.supabase = supabase;
  }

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
    const { error: wsErr } = await this.supabase.from('workspaces').insert(workspace);
    if (wsErr) throw new Error(`Supabase workspace insert error: ${wsErr.message}`);
    const { error: devErr } = await this.supabase.from('workspace_devices').insert(device);
    if (devErr) throw new Error(`Supabase device insert error: ${devErr.message}`);
    return { workspace, device };
  }

  private async insertDeviceHandlingRace(
    workspaceId: string,
    created: DeviceRecord,
    clientId: string | undefined,
    labelPrefix: string
  ): Promise<DeviceRecord> {
    const { error } = await this.supabase.from('workspace_devices').insert(created);
    if (!error) return created;
    if (error.code === '23505' && clientId) {
      const { data: winner } = await this.supabase
        .from('workspace_devices')
        .select('*')
        .eq('workspace_id', workspaceId)
        .eq('client_instance_id', clientId)
        .maybeSingle();
      if (winner) {
        return winner as DeviceRecord;
      }
    }
    throw new Error(`${labelPrefix}: ${error.message}`);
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

    const { data: existingWs, error: existingWsErr } = await this.supabase
      .from('workspaces')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();

    if (existingWsErr) {
      throw new Error(`Supabase workspace lookup error: ${existingWsErr.message}`);
    }

    if (!existingWs) {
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

    const ws = existingWs as WorkspaceRecord;
    const [devsRes, itemsRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('*')
        .eq('workspace_id', ws.id)
        .order('created_at', { ascending: true }),
      this.supabase
        .from('feed_items')
        .select('*')
        .eq('workspace_id', ws.id)
        .order('created_at', { ascending: false }),
    ]);
    if (devsRes.error) {
      throw new Error(`Supabase devices query error: ${devsRes.error.message}`);
    }
    if (itemsRes.error) {
      throw new Error(`Supabase items query error: ${itemsRes.error.message}`);
    }

    const devList = (devsRes.data ?? []) as DeviceRecord[];
    const matched = findMatchingDevice(devList, reuseId, clientIds);

    let activeDevice: DeviceRecord;
    if (matched) {
      const now = new Date().toISOString();
      const updates: Record<string, unknown> = { last_seen_at: now };
      const nextClientId = resolveMatchedDeviceClientIdUpdate(matched, devList, reuseId, clientId);
      if (nextClientId) {
        updates.client_instance_id = nextClientId;
      }
      const { error: updErr } = await this.supabase
        .from('workspace_devices')
        .update(updates)
        .eq('id', matched.id)
        .eq('workspace_id', ws.id);
      if (updErr && updErr.code !== '23505') {
        throw new Error(`Supabase device update error: ${updErr.message}`);
      }
      matched.last_seen_at = now;
      if (nextClientId && !updErr) {
        matched.client_instance_id = nextClientId;
      }
      activeDevice = matched;
    } else if (devList.length < ws.max_devices) {
      const created = buildNewDevice({
        workspaceId: ws.id,
        label,
        existingDevices: devList,
        clientInstanceId: clientId,
      });
      activeDevice = await this.insertDeviceHandlingRace(
        ws.id,
        created,
        clientId,
        'Supabase device insert error'
      );
      if (!devList.some((d) => d.id === activeDevice.id)) {
        devList.push(activeDevice);
      }
    } else {
      return { ok: false, reason: 'device_limit', workspace: ws, devices: devList };
    }

    const nowMs = Date.now();
    const allItems = (itemsRes.data ?? []) as FeedItemRecord[];
    const items = allItems.filter((it) => !isExpired(it, nowMs));
    const usedBytes = items.reduce((sum, it) => sum + Number(it.size_bytes || 0), 0);
    return {
      ok: true,
      workspace: ws,
      devices: devList,
      items,
      usedBytes,
      deviceId: activeDevice.id,
      clientInstanceId: activeDevice.client_instance_id ?? clientId,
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

    const { data: wsData, error: wsErr } = await this.supabase
      .from('workspaces')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true })
      .limit(1)
      .maybeSingle();
    if (wsErr) throw new Error(`Supabase replace workspace lookup error: ${wsErr.message}`);
    if (!wsData) return { ok: false, reason: 'not_found' };
    const ws = wsData as WorkspaceRecord;

    const { data: devsData, error: devsErr } = await this.supabase
      .from('workspace_devices')
      .select('*')
      .eq('workspace_id', ws.id)
      .order('created_at', { ascending: true });
    if (devsErr) throw new Error(`Supabase replace devices query error: ${devsErr.message}`);
    const devs = (devsData ?? []) as DeviceRecord[];

    const existingForClient =
      clientIds.length > 0
        ? findMatchingDevice(
            devs.filter((d) => d.id !== replaceDeviceId),
            undefined,
            clientIds
          )
        : undefined;
    if (existingForClient) {
      await this.supabase
        .from('workspace_devices')
        .update({ last_seen_at: now })
        .eq('id', existingForClient.id)
        .eq('workspace_id', ws.id);
      existingForClient.last_seen_at = now;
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

    const nextPairCode = generatePairCode();
    const [{ error: delErr }, { error: codeErr }] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .delete()
        .eq('id', replaceDeviceId)
        .eq('workspace_id', ws.id),
      this.supabase
        .from('workspaces')
        .update({ pair_code: nextPairCode })
        .eq('id', ws.id),
    ]);
    if (delErr) throw new Error(`Supabase replace delete error: ${delErr.message}`);
    if (codeErr) throw new Error(`Supabase replace pair_code rotate error: ${codeErr.message}`);
    const updatedWs: WorkspaceRecord = { ...ws, pair_code: nextPairCode };

    const remaining = devs.filter((d) => d.id !== replaceDeviceId);
    const created = buildNewDevice({
      workspaceId: ws.id,
      label,
      existingDevices: remaining,
      clientInstanceId: clientId,
      preferredColorSlot: target.color_slot,
      nowIso: now,
    });
    const active = await this.insertDeviceHandlingRace(
      ws.id,
      created,
      clientId,
      'Supabase replace insert error'
    );
    return {
      ok: true,
      workspace: updatedWs,
      devices: [...remaining, active],
      deviceId: active.id,
      clientInstanceId: active.client_instance_id ?? clientId,
    };
  }

  async getWorkspaceState(
    workspaceId: string,
    deviceId: string,
    scheduleCleanup?: (fn: () => Promise<void>) => void
  ): Promise<WorkspaceStateSnapshot | null> {
    const nowMs = Date.now();
    const [wsRes, devRes, itemsRes] = await Promise.all([
      this.supabase.from('workspaces').select('*').eq('id', workspaceId).maybeSingle(),
      this.supabase
        .from('workspace_devices')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: true }),
      this.supabase
        .from('feed_items')
        .select('*')
        .eq('workspace_id', workspaceId)
        .order('created_at', { ascending: false }),
    ]);

    if (wsRes.error) throw new Error(`Supabase workspace query error: ${wsRes.error.message}`);
    if (devRes.error) throw new Error(`Supabase devices query error: ${devRes.error.message}`);
    if (itemsRes.error) throw new Error(`Supabase items query error: ${itemsRes.error.message}`);
    if (!wsRes.data) return null;

    const devList = (devRes.data ?? []) as DeviceRecord[];
    if (!devList.some((d) => d.id === deviceId)) return null;

    const allItems = (itemsRes.data ?? []) as FeedItemRecord[];
    const expiredItems = allItems.filter((it) => isExpired(it, nowMs));
    if (expiredItems.length > 0) {
      const expiredIds = expiredItems.map((it) => it.id);
      const itemBlobKeys = expiredItems.map((it) => it.blob_key).filter((k): k is string => Boolean(k));
      runBackground(async () => {
        const dropBlobKeys = await collectOwnedDropBlobKeysForSupabase(
          this.supabase,
          workspaceId,
          expiredIds
        ).catch(() => []);
        const blobKeys = [...itemBlobKeys, ...dropBlobKeys];
        await Promise.all([
          deleteBlobsBatch(blobKeys).catch(() => undefined),
          this.supabase
            .from('feed_items')
            .delete()
            .eq('workspace_id', workspaceId)
            .in('id', expiredIds),
        ]);
      }, scheduleCleanup);
    }

    const items = allItems.filter((it) => !isExpired(it, nowMs));
    const usedBytes = items.reduce((sum, it) => sum + Number(it.size_bytes || 0), 0);
    return { workspace: wsRes.data as WorkspaceRecord, devices: devList, items, usedBytes };
  }

  async verifyWorkspaceDevice(workspaceId: string, deviceId: string): Promise<boolean> {
    const { data, error } = await this.supabase
      .from('workspace_devices')
      .select('id')
      .eq('id', deviceId)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (error) throw new Error(`Supabase device verify error: ${error.message}`);
    return Boolean(data);
  }

  async getItemBlobKeyForDevice(
    workspaceId: string,
    deviceId: string,
    itemId: string
  ): Promise<ItemBlobKeyResult> {
    const [devRes, itemRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('blob_key, expires_at')
        .eq('id', itemId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
    ]);
    if (devRes.error) throw new Error(`Supabase device verify error: ${devRes.error.message}`);
    if (itemRes.error) throw new Error(`Supabase item blob lookup error: ${itemRes.error.message}`);
    if (!devRes.data) return { ok: false, reason: 'unauthorized' };

    const row = itemRes.data as { blob_key?: string | null; expires_at?: string | null } | null;
    if (!row || !row.blob_key) return { ok: false, reason: 'not_found' };
    if (row.expires_at && Date.parse(row.expires_at) <= Date.now()) {
      return { ok: false, reason: 'not_found' };
    }
    return { ok: true, blobKey: row.blob_key };
  }

  async getItemBlobKeysForDevice(
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ): Promise<ItemBlobKeysBatchResult> {
    const uniqueIds = Array.from(new Set(itemIds.filter(Boolean)));
    if (uniqueIds.length === 0) {
      const ok = await this.verifyWorkspaceDevice(workspaceId, deviceId);
      return ok ? { ok: true, blobKeys: {} } : { ok: false, reason: 'unauthorized' };
    }

    const [devRes, itemsRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('id, blob_key, expires_at')
        .eq('workspace_id', workspaceId)
        .in('id', uniqueIds),
    ]);
    if (devRes.error) throw new Error(`Supabase device verify error: ${devRes.error.message}`);
    if (itemsRes.error) throw new Error(`Supabase batch item blob lookup error: ${itemsRes.error.message}`);
    if (!devRes.data) return { ok: false, reason: 'unauthorized' };

    const nowMs = Date.now();
    const blobKeys: Record<string, string> = {};
    for (const row of (itemsRes.data ?? []) as Array<{
      id: string;
      blob_key?: string | null;
      expires_at?: string | null;
    }>) {
      if (!row.blob_key) continue;
      if (row.expires_at && Date.parse(row.expires_at) <= nowMs) continue;
      blobKeys[row.id] = row.blob_key;
    }
    return { ok: true, blobKeys };
  }

  async getWorkspaceQuotaSummary(
    workspaceId: string,
    deviceId: string
  ): Promise<WorkspaceQuotaSummary> {
    const nowMs = Date.now();
    const [wsRes, devRes, itemsRes] = await Promise.all([
      this.supabase
        .from('workspaces')
        .select('id, plan, storage_limit_bytes, max_devices')
        .eq('id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('size_bytes, expires_at')
        .eq('workspace_id', workspaceId),
    ]);
    if (wsRes.error) throw new Error(`Supabase workspace quota lookup error: ${wsRes.error.message}`);
    if (devRes.error) throw new Error(`Supabase device verify error: ${devRes.error.message}`);
    if (itemsRes.error) throw new Error(`Supabase quota items lookup error: ${itemsRes.error.message}`);
    if (!wsRes.data || !devRes.data) {
      return { ok: false, reason: 'unauthorized' };
    }
    const usedBytes = ((itemsRes.data ?? []) as Array<{ size_bytes: number; expires_at: string | null }>)
      .filter((it) => !it.expires_at || Date.parse(it.expires_at) > nowMs)
      .reduce((sum, it) => sum + Number(it.size_bytes || 0), 0);
    return {
      ok: true,
      workspace: wsRes.data as Pick<
        WorkspaceRecord,
        'id' | 'plan' | 'storage_limit_bytes' | 'max_devices'
      >,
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

    const { data: ws, error: wsErr } = await this.supabase
      .from('workspaces')
      .select('*')
      .eq('pair_code', code)
      .maybeSingle();
    if (wsErr) throw new Error(`Supabase pair workspace lookup error: ${wsErr.message}`);
    if (!ws) return { ok: false, reason: 'not_found' };

    const workspace = ws as WorkspaceRecord;
    const { data: devsData, error: devsErr } = await this.supabase
      .from('workspace_devices')
      .select('*')
      .eq('workspace_id', workspace.id)
      .order('created_at', { ascending: true });
    if (devsErr) throw new Error(`Supabase pair device list error: ${devsErr.message}`);
    const devList = (devsData ?? []) as DeviceRecord[];

    const existing = findMatchingDevice(devList, reuseIds, clientIds);
    if (existing) {
      const updates: Record<string, unknown> = { last_seen_at: now };
      const nextClientId = resolveMatchedDeviceClientIdUpdate(existing, devList, reuseIds, clientId);
      if (nextClientId) {
        updates.client_instance_id = nextClientId;
      }
      const { error: updateErr } = await this.supabase
        .from('workspace_devices')
        .update(updates)
        .eq('id', existing.id)
        .eq('workspace_id', workspace.id);
      if (updateErr && updateErr.code !== '23505') {
        throw new Error(`Supabase pair existing device update error: ${updateErr.message}`);
      }
      return {
        ok: true,
        workspace,
        device: {
          ...existing,
          last_seen_at: now,
          ...(nextClientId && !updateErr ? { client_instance_id: nextClientId } : {}),
        },
      };
    }

    if (devList.length >= workspace.max_devices) {
      return { ok: false, reason: 'device_limit' };
    }

    const created = buildNewDevice({
      workspaceId: workspace.id,
      label,
      existingDevices: devList,
      clientInstanceId: clientId,
      nowIso: now,
    });
    const device = await this.insertDeviceHandlingRace(
      workspace.id,
      created,
      clientId,
      'Supabase pair error'
    );
    return { ok: true, workspace, device };
  }

  async addFeedItem(input: AddFeedItemInput): Promise<AddFeedItemResult> {
    const now = new Date();
    const [wsRes, devRes, usageRes] = await Promise.all([
      this.supabase.from('workspaces').select('*').eq('id', input.workspaceId).maybeSingle(),
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', input.deviceId)
        .eq('workspace_id', input.workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('size_bytes, expires_at')
        .eq('workspace_id', input.workspaceId),
    ]);
    if (wsRes.error) throw new Error(`Supabase workspace lookup error: ${wsRes.error.message}`);
    if (devRes.error) throw new Error(`Supabase device lookup error: ${devRes.error.message}`);
    if (usageRes.error) throw new Error(`Supabase usage lookup error: ${usageRes.error.message}`);
    if (!wsRes.data || !devRes.data) return { ok: false, reason: 'unauthorized' };

    const ws = wsRes.data as WorkspaceRecord;
    const nowMs = now.getTime();
    const usedBytes = (usageRes.data ?? [])
      .filter((row) => !row.expires_at || Date.parse(String(row.expires_at)) > nowMs)
      .reduce((sum, row) => sum + Number(row.size_bytes || 0), 0);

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

    const { error } = await this.supabase.from('feed_items').insert(built.item);
    if (error) throw new Error(`Supabase item insert error: ${error.message}`);
    return built;
  }

  async removeFeedItem(workspaceId: string, deviceId: string, itemId: string): Promise<boolean> {
    const [devRes, itemRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('id, blob_key')
        .eq('id', itemId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
    ]);
    if (devRes.error) throw new Error(`Supabase device lookup error: ${devRes.error.message}`);
    if (itemRes.error) throw new Error(`Supabase item lookup error: ${itemRes.error.message}`);
    if (!devRes.data || !itemRes.data) return false;

    const blobKey = (itemRes.data as { blob_key?: string | null }).blob_key;
    const dropBlobKeys = await collectOwnedDropBlobKeysForSupabase(
      this.supabase,
      workspaceId,
      [itemId]
    ).catch(() => []);
    const allBlobKeys = [...(blobKey ? [blobKey] : []), ...dropBlobKeys];
    if (allBlobKeys.length === 1) {
      await deleteBlob(allBlobKeys[0]).catch(() => undefined);
    } else if (allBlobKeys.length > 1) {
      await deleteBlobsBatch(allBlobKeys).catch(() => undefined);
    }

    const { error } = await this.supabase
      .from('feed_items')
      .delete()
      .eq('id', itemId)
      .eq('workspace_id', workspaceId);
    if (error) throw new Error(`Supabase item delete error: ${error.message}`);
    return true;
  }

  async removeFeedItemsBatch(
    workspaceId: string,
    deviceId: string,
    itemIds: readonly string[]
  ): Promise<number> {
    const ids = Array.from(new Set(itemIds.map((id) => id.trim()).filter(Boolean)));
    if (ids.length === 0) return 0;

    const [devRes, itemsRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('id, blob_key')
        .eq('workspace_id', workspaceId)
        .in('id', ids),
    ]);
    if (devRes.error) throw new Error(`Supabase device lookup error: ${devRes.error.message}`);
    if (itemsRes.error) throw new Error(`Supabase batch item lookup error: ${itemsRes.error.message}`);
    if (!devRes.data) return 0;

    const rows = (itemsRes.data ?? []) as Array<{ id: string; blob_key?: string | null }>;
    if (rows.length === 0) return 0;

    const foundIds = rows.map((r) => r.id);
    const dropBlobKeys = await collectOwnedDropBlobKeysForSupabase(
      this.supabase,
      workspaceId,
      foundIds
    ).catch(() => []);
    const blobKeys = [
      ...rows.map((r) => r.blob_key).filter((k): k is string => Boolean(k)),
      ...dropBlobKeys,
    ];
    if (blobKeys.length > 0) {
      await deleteBlobsBatch(blobKeys).catch(() => undefined);
    }

    const { error } = await this.supabase
      .from('feed_items')
      .delete()
      .eq('workspace_id', workspaceId)
      .in('id', foundIds);
    if (error) throw new Error(`Supabase batch item delete error: ${error.message}`);
    return foundIds.length;
  }

  async updateFeedItem(input: UpdateFeedItemInput): Promise<FeedItemRecord | null> {
    const [devRes, itemRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', input.deviceId)
        .eq('workspace_id', input.workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('*')
        .eq('id', input.itemId)
        .eq('workspace_id', input.workspaceId)
        .maybeSingle(),
    ]);
    if (devRes.error) throw new Error(`Supabase device lookup error: ${devRes.error.message}`);
    if (itemRes.error) throw new Error(`Supabase item lookup error: ${itemRes.error.message}`);
    if (!devRes.data || !itemRes.data) return null;

    const updated: FeedItemRecord = {
      ...(itemRes.data as FeedItemRecord),
      kind: input.kind,
      encrypted_meta: input.encryptedMeta,
      encrypted_body: input.encryptedBody,
    };

    const { error } = await this.supabase
      .from('feed_items')
      .update({
        kind: updated.kind,
        encrypted_meta: updated.encrypted_meta,
        encrypted_body: updated.encrypted_body,
      })
      .eq('id', input.itemId)
      .eq('workspace_id', input.workspaceId);
    if (error) throw new Error(`Supabase item update error: ${error.message}`);
    return updated;
  }

  async removeWorkspaceDevice(
    workspaceId: string,
    requesterDeviceId: string,
    targetDeviceId: string,
    options?: { allowLastDevice?: boolean }
  ): Promise<RemoveDeviceResult> {
    const { data: devs, error: devErr } = await this.supabase
      .from('workspace_devices')
      .select('id')
      .eq('workspace_id', workspaceId);
    if (devErr) throw new Error(`Supabase device lookup error: ${devErr.message}`);
    const devIds = new Set((devs ?? []).map((d) => String(d.id)));
    if (!devIds.has(requesterDeviceId)) return { ok: false, reason: 'unauthorized' };
    if (!devIds.has(targetDeviceId)) return { ok: false, reason: 'not_found' };
    if (devIds.size <= 1) {
      if (options?.allowLastDevice !== true) {
        return { ok: false, reason: 'last_device' };
      }
      const { data: wsRow, error: wsErr } = await this.supabase
        .from('workspaces')
        .select('user_id')
        .eq('id', workspaceId)
        .maybeSingle();
      if (wsErr) throw new Error(`Supabase workspace owner lookup error: ${wsErr.message}`);
      if (!wsRow || !(wsRow as { user_id?: string | null }).user_id) {
        return { ok: false, reason: 'last_device' };
      }
    }

    const nextPairCode = generatePairCode();
    const [{ error }, { error: rotateErr }] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .delete()
        .eq('id', targetDeviceId)
        .eq('workspace_id', workspaceId),
      this.supabase
        .from('workspaces')
        .update({ pair_code: nextPairCode })
        .eq('id', workspaceId),
    ]);
    if (error) throw new Error(`Supabase device delete error: ${error.message}`);
    if (rotateErr) throw new Error(`Supabase device delete pair_code rotate error: ${rotateErr.message}`);
    return { ok: true, pairCode: nextPairCode };
  }

  async renameWorkspaceDevice(
    workspaceId: string,
    requesterDeviceId: string,
    targetDeviceId: string,
    label: string
  ): Promise<RenameDeviceResult> {
    const { data: devs, error: devErr } = await this.supabase
      .from('workspace_devices')
      .select('id')
      .eq('workspace_id', workspaceId);
    if (devErr) throw new Error(`Supabase device lookup error: ${devErr.message}`);
    const devIds = new Set((devs ?? []).map((d) => String(d.id)));
    if (!devIds.has(requesterDeviceId)) return { ok: false, reason: 'unauthorized' };
    if (!devIds.has(targetDeviceId)) return { ok: false, reason: 'not_found' };

    const { error } = await this.supabase
      .from('workspace_devices')
      .update({ label })
      .eq('id', targetDeviceId)
      .eq('workspace_id', workspaceId);
    if (error) throw new Error(`Supabase device rename error: ${error.message}`);
    return { ok: true, label };
  }

  async clearWorkspaceFeed(workspaceId: string, deviceId: string): Promise<boolean> {
    const [devRes, itemsRes] = await Promise.all([
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('blob_key')
        .eq('workspace_id', workspaceId)
        .not('blob_key', 'is', null),
    ]);
    if (devRes.error) throw new Error(`Supabase device lookup error: ${devRes.error.message}`);
    if (itemsRes.error) throw new Error(`Supabase items lookup error: ${itemsRes.error.message}`);
    if (!devRes.data) return false;

    const dropBlobKeys = await collectOwnedDropBlobKeysForSupabase(
      this.supabase,
      workspaceId
    ).catch(() => []);
    const clearBlobKeys = [
      ...(itemsRes.data ?? [])
        .map((it) => (it as { blob_key?: string | null }).blob_key)
        .filter((k): k is string => Boolean(k)),
      ...dropBlobKeys,
    ];
    if (clearBlobKeys.length > 0) {
      await deleteBlobsBatch(clearBlobKeys).catch(() => undefined);
    }

    const { error } = await this.supabase.from('feed_items').delete().eq('workspace_id', workspaceId);
    if (error) throw new Error(`Supabase clear feed error: ${error.message}`);
    return true;
  }

  async deleteWorkspaceAndAccount(
    workspaceId: string,
    deviceId: string,
    userId?: string | null
  ): Promise<boolean> {
    const [wsRes, devRes, itemsRes] = await Promise.all([
      this.supabase.from('workspaces').select('id, user_id').eq('id', workspaceId).maybeSingle(),
      this.supabase
        .from('workspace_devices')
        .select('id')
        .eq('id', deviceId)
        .eq('workspace_id', workspaceId)
        .maybeSingle(),
      this.supabase
        .from('feed_items')
        .select('blob_key')
        .eq('workspace_id', workspaceId)
        .not('blob_key', 'is', null),
    ]);
    if (wsRes.error) throw new Error(`Supabase workspace lookup error: ${wsRes.error.message}`);
    if (devRes.error) throw new Error(`Supabase device lookup error: ${devRes.error.message}`);
    if (itemsRes.error) throw new Error(`Supabase items lookup error: ${itemsRes.error.message}`);
    if (!wsRes.data || !devRes.data) return false;

    const ownerUserId = (wsRes.data as { user_id?: string | null }).user_id;
    if (userId && ownerUserId !== userId) {
      return false;
    }

    const dropBlobKeys = await collectOwnedDropBlobKeysForSupabase(
      this.supabase,
      workspaceId
    ).catch(() => []);
    const blobKeys = [
      ...(itemsRes.data ?? [])
        .map((it) => (it as { blob_key?: string | null }).blob_key)
        .filter((k): k is string => Boolean(k)),
      ...dropBlobKeys,
    ];
    if (blobKeys.length > 0) {
      await deleteBlobsBatch(blobKeys).catch(() => undefined);
    }

    const { error } = await this.supabase.from('workspaces').delete().eq('id', workspaceId);
    if (error) throw new Error(`Supabase workspace delete error: ${error.message}`);
    if (ownerUserId) {
      await this.supabase.auth.admin.deleteUser(ownerUserId).catch(() => undefined);
    }
    return true;
  }

  async reserveUploadQuota(
    workspaceId: string,
    deviceId: string,
    blobKey: string,
    uploadId: string,
    sizeBytes: number,
    totalParts: number
  ): Promise<ReserveUploadResult> {
    const cutoffIso = new Date(Date.now() - RESERVATION_TTL_MS).toISOString();
    const nowIso = new Date().toISOString();

    const quota = await this.getWorkspaceQuotaSummary(workspaceId, deviceId);
    if (!quota.ok) return { ok: false, reason: 'unauthorized' };

    const limits = getWorkspaceLimits(quota.workspace);
    if (sizeBytes > limits.maxFileBytes) {
      return { ok: false, reason: 'file_too_large' };
    }

    await this.supabase
      .from('upload_sessions')
      .delete()
      .eq('workspace_id', workspaceId)
      .lt('created_at', cutoffIso);

    const { data: activeSessions, error: sessErr } = await this.supabase
      .from('upload_sessions')
      .select('size_bytes')
      .eq('workspace_id', workspaceId);
    if (sessErr) throw new Error(`Supabase upload session lookup error: ${sessErr.message}`);

    const active = (activeSessions ?? []) as Array<{ size_bytes: number }>;
    if (active.length >= MAX_CONCURRENT_MULTIPART_UPLOADS) {
      return { ok: false, reason: 'too_many_uploads' };
    }

    const reserved = active.reduce((sum, s) => sum + Number(s.size_bytes || 0), 0);
    if (quota.usedBytes + reserved + sizeBytes > quota.workspace.storage_limit_bytes) {
      return { ok: false, reason: 'storage_full' };
    }

    const { error: insErr } = await this.supabase.from('upload_sessions').insert({
      blob_key: blobKey,
      workspace_id: workspaceId,
      device_id: deviceId,
      upload_id: uploadId,
      size_bytes: sizeBytes,
      total_parts: totalParts,
      created_at: nowIso,
    });
    if (insErr) throw new Error(`Supabase upload session insert error: ${insErr.message}`);
    return { ok: true };
  }

  async verifyUploadSession(
    workspaceId: string,
    blobKey: string,
    uploadId: string
  ): Promise<{ ok: true; totalParts: number; sizeBytes: number } | { ok: false }> {
    const { data, error } = await this.supabase
      .from('upload_sessions')
      .select('total_parts, size_bytes, upload_id')
      .eq('blob_key', blobKey)
      .eq('workspace_id', workspaceId)
      .maybeSingle();
    if (error || !data) return { ok: false };
    const row = data as { total_parts: number; size_bytes: number; upload_id: string };
    if (row.upload_id !== uploadId) return { ok: false };
    return { ok: true, totalParts: row.total_parts, sizeBytes: row.size_bytes };
  }

  async releaseUploadQuota(workspaceId: string, blobKey: string): Promise<void> {
    await this.supabase
      .from('upload_sessions')
      .delete()
      .eq('blob_key', blobKey)
      .eq('workspace_id', workspaceId);
  }

  async setWorkspacePlan(workspaceId: string, input: SetWorkspacePlanInput): Promise<boolean> {
    const patch = buildPlanPatch(input);
    const { data, error } = await this.supabase
      .from('workspaces')
      .update(patch)
      .eq('id', workspaceId)
      .select('id')
      .maybeSingle();
    if (error) throw new Error(`Supabase plan update error: ${error.message}`);
    return Boolean(data);
  }

  async findWorkspaceByStripeCustomerId(customerId: string): Promise<WorkspaceRecord | null> {
    const { data, error } = await this.supabase
      .from('workspaces')
      .select('*')
      .eq('stripe_customer_id', customerId)
      .limit(1)
      .maybeSingle();
    if (error) throw new Error(`Supabase customer lookup error: ${error.message}`);
    return (data as WorkspaceRecord | null) ?? null;
  }

  async getWorkspaceWrappedKey(workspaceId: string): Promise<WorkspaceWrappedKeyRow | null> {
    const { data, error } = await this.supabase
      .from('workspaces')
      .select('wrapped_wmk, wmk_salt, wmk_iv, wmk_kdf_iterations, wmk_wrap_kind, wmk_fingerprint')
      .eq('id', workspaceId)
      .maybeSingle();
    if (error) throw new Error(`Supabase wrapped key lookup error: ${error.message}`);
    return parseWrappedKeyRow(data as Partial<WorkspaceRecord> | null);
  }

  async getWorkspaceOwnerUserId(workspaceId: string): Promise<string | null | undefined> {
    const { data, error } = await this.supabase
      .from('workspaces')
      .select('user_id')
      .eq('id', workspaceId)
      .maybeSingle();
    if (error) throw new Error(`Supabase workspace owner lookup error: ${error.message}`);
    if (!data) return undefined;
    return (data as { user_id?: string | null }).user_id ?? null;
  }

  async saveWorkspaceWrappedKey(
    workspaceId: string,
    input: WorkspaceWrappedKeyRow,
    options?: { allowRotate?: boolean }
  ): Promise<{ ok: true } | { ok: false; reason: 'not_found' | 'fingerprint_mismatch' }> {
    const allowRotate = options?.allowRotate === true;
    const { data: existing, error: fetchErr } = await this.supabase
      .from('workspaces')
      .select('id, wrapped_wmk, wmk_fingerprint')
      .eq('id', workspaceId)
      .maybeSingle();
    if (fetchErr) throw new Error(`Supabase wrapped key read error: ${fetchErr.message}`);
    if (!existing) return { ok: false, reason: 'not_found' };
    const row = existing as Pick<WorkspaceRecord, 'id' | 'wrapped_wmk' | 'wmk_fingerprint'>;
    if (
      !allowRotate &&
      row.wrapped_wmk &&
      row.wmk_fingerprint &&
      row.wmk_fingerprint !== input.fingerprint
    ) {
      return { ok: false, reason: 'fingerprint_mismatch' };
    }
    const { error: updateErr } = await this.supabase
      .from('workspaces')
      .update(buildWrappedKeyPatch(input))
      .eq('id', workspaceId);
    if (updateErr) throw new Error(`Supabase wrapped key update error: ${updateErr.message}`);
    return { ok: true };
  }
}
