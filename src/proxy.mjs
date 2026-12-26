/**
 * Secrets proxy core. The real credential exists only inside this object
 * (the host-service side). Machines hold a worthless dummy. Identity comes
 * from the caller, which on Virtax is WhoIs: the worker names the machine
 * that owns the source address, so identical forks are still distinct.
 */
import { timingSafeEqual } from "node:crypto";

const MAX_AUDIT = 1000;
function equalSecret(a,b){const x=Buffer.from(String(a));const y=Buffer.from(String(b));return x.length===y.length && timingSafeEqual(x,y);}
function stripAuth(headers={}){return Object.fromEntries(Object.entries(headers).filter(([k])=>k.toLowerCase()!=="authorization"));}
function scrubResponse(v, secret){if(typeof v==="string")return v.split(secret).join("[redacted]");if(Array.isArray(v))return v.map(x=>scrubResponse(x,secret));if(v&&typeof v==="object")return Object.fromEntries(Object.entries(v).filter(([k])=>k.toLowerCase()!=="authorization").map(([k,x])=>[k,scrubResponse(x,secret)]));return v;}

export class SecretsProxy {
  #realCredential;
  #dummy;
  #upstream;
  #policies = new Map();
  #audit = [];

  constructor({ realCredential, dummy, upstream }) {
    if (!realCredential || !dummy) throw new Error("credential and dummy required");
    if (realCredential === dummy) throw new Error("dummy must differ from real credential");
    this.#realCredential = realCredential;
    this.#dummy = dummy;
    this.#upstream = upstream;
  }

  setPolicy(identity, scopes) {
    this.#policies.set(identity, { scopes: new Set(scopes), revoked: false });
  }

  revoke(identity) {
    const policy = this.#policies.get(identity);
    if (policy) policy.revoked = true;
  }

  /**
   * Handle one request from a machine. The dummy proves nothing by itself;
   * the identity must hold a live policy granting the scope. The real
   * credential is injected here, outside the machine, and never returned.
   */
  async handle({ identity, dummy, scope, request }) {
    const decide = (allowed, reason) => {
      this.#audit.push({ identity, scope, allowed, reason }); if(this.#audit.length>MAX_AUDIT)this.#audit.splice(0,this.#audit.length-MAX_AUDIT);
      return allowed;
    };
    if (!equalSecret(dummy,this.#dummy)) {
      decide(false, "bad dummy");
      return { ok: false, status: 401, reason: "bad dummy" };
    }
    const policy = this.#policies.get(identity);
    if (!policy) {
      decide(false, "unknown identity");
      return { ok: false, status: 403, reason: "unknown identity" };
    }
    if (policy.revoked) {
      decide(false, "policy revoked");
      return { ok: false, status: 403, reason: "policy revoked" };
    }
    if (!policy.scopes.has(scope)) {
      decide(false, "scope not granted");
      return { ok: false, status: 403, reason: "scope not granted" };
    }
    decide(true, "allowed");
    const response = await this.#upstream({
      ...request,
      headers: { ...stripAuth(request.headers ?? {}), authorization: `Bearer ${this.#realCredential}` },
    });
    return { ok: true, status: 200, response: scrubResponse(response,this.#realCredential) };
  }

  audit() {
    return structuredClone(this.#audit);
  }
}
