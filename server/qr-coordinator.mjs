import { randomUUID } from 'node:crypto';

const terminal = new Set(['verified', 'failed', 'expired', 'cancelled']);
function failure(message, code, statusCode = 400) { return Object.assign(new Error(message), { code, statusCode }); }

// Login lifecycle is independent of provider protocols and HTTP rendering.
export class QrCoordinator {
  constructor({ providers, onStart, onSuccess, onFailure, onCancel, timeoutMs = 240_000 }) {
    Object.assign(this, { providers, onStart, onSuccess, onFailure, onCancel, timeoutMs });
    this.sessions = new Map();
  }
  active(session) { return !!session && !terminal.has(session.state) && this.sessions.get(session.account.id) === session; }
  async start(account) {
    const existing = this.sessions.get(account.id);
    if (this.active(existing)) return this.status(account.id);
    if (existing?.busy) throw failure('上一扫码会话正在清理，请稍候重试', 'QR_CLEANING', 409);
    const provider = this.providers(account.platform);
    if (!provider) throw failure('此平台尚未接入可复用 Catbus 的扫码提供方', 'QR_UNSUPPORTED');
    const busy = [...this.sessions.values()].find(s => s.account.platform === account.platform && s.busy);
    if (busy) throw failure('该平台已有扫码会话，请先完成或取消它', 'QR_PLATFORM_BUSY', 409);
    const session = { id: randomUUID(), account, state: 'starting', started: Date.now(), error: null, entry: null, completion: null, endPromise: null, busy: true };
    this.sessions.set(account.id, session);
    try {
      session.onStartPromise = Promise.resolve().then(() => this.onStart(account));
      await session.onStartPromise;
      if (!this.active(session)) return this.status(account.id);
      session.startPromise = provider.start(account, session.id);
      session.entry = await session.startPromise;
      if (!this.active(session)) return this.status(account.id);
      session.state = 'waiting_for_scan';
      session.timer = setTimeout(() => { void this.end(session, 'expired', '二维码已过期，请重新获取').catch(() => {}); }, this.timeoutMs);
      session.timer.unref?.();
      session.completion = this.finish(session);
      session.completion.catch(() => {});
      return this.status(account.id);
    } catch (error) {
      await this.end(session, 'failed', error.message);
      throw error;
    }
  }
  async finish(session) {
    try {
      const envelope = await session.entry.completed;
      if (!this.active(session)) return;
      session.state = 'authenticated';
      await this.onSuccess(session.account, envelope, () => this.active(session));
      if (this.active(session)) session.state = 'verified';
    } catch (error) {
      if (this.active(session)) {
        session.state = 'failed'; session.error = error.message;
        await this.onFailure(session.account, session.error);
      }
    } finally {
      clearTimeout(session.timer);
      // An external end() owns cleanup once it has claimed the session. In particular,
      // don't free the platform lock while onSuccess is still validating identity.
      if (!session.endPromise) await this.release(session);
    }
  }
  async release(session) {
    if (!session.cleanupPromise) session.cleanupPromise = Promise.resolve().then(() => session.entry?.cleanup?.()).finally(() => { session.busy = false; });
    await session.cleanupPromise;
  }
  async end(session, state, error = null) {
    if (!session) return;
    if (session.endPromise) return session.endPromise;
    if (terminal.has(session.state)) {
      // Natural completion may have set a terminal state just before its callback and
      // cleanup finish. Keep callers from observing the platform as free too early.
      if (session.busy && session.completion) await session.completion.catch(() => {});
      return session.cleanupPromise;
    }
    session.state = state; session.error = error; clearTimeout(session.timer);
    session.endPromise = (async () => {
      try {
        if (session.onStartPromise) await session.onStartPromise.catch(() => {});
        if (!session.entry && session.startPromise) session.entry = await session.startPromise.catch(() => null);
        await session.entry?.cancel?.();
        // finish() may be doing the online identity check. Its active() guard now
        // sees the terminal state, and it must settle before cancellation is recorded.
        if (session.completion) await session.completion.catch(() => {});
        if (state === 'cancelled') await this.onCancel(session.account);
        else await this.onFailure(session.account, error || '扫码登录失败');
      } finally { await this.release(session); }
    })();
    return session.endPromise;
  }
  async cancel(id) {
    const session = this.sessions.get(id);
    await this.end(session, 'cancelled');
    return { status: session?.state || 'cancelled', qrReady: false };
  }
  async status(id) {
    const session = this.sessions.get(id);
    if (!session) return null;
    let image = null;
    if (this.active(session) && session.state !== 'authenticated') image = await session.entry?.readImage();
    const progress = session.entry?.progress?.();
    return { status: session.state === 'waiting_for_scan' && progress === 'scanned' ? 'scanned' : session.state, qrReady: !!image, qrUrl: image ? '/api/accounts/' + encodeURIComponent(id) + '/qr.png?v=' + session.id : null, expiresAt: new Date(session.started + this.timeoutMs).toISOString(), error: session.error };
  }
  async image(id) {
    const session = this.sessions.get(id);
    if (!this.active(session)) throw failure('当前扫码会话已结束', 'QR_ENDED', 410);
    const image = await session.entry?.readImage();
    if (!image) throw failure('提供方尚未生成二维码，请稍候', 'QR_NOT_READY', 404);
    return image;
  }
  async shutdown() { await Promise.allSettled([...this.sessions.keys()].map(id => this.cancel(id))); }
}
