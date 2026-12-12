export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/customers") {
      if (request.method === "GET") {
        const { results } = await env.DB.prepare("SELECT * FROM customers").all();
        const customers = (results || []).map(row => {
          const meta = safeParseObject(row.transactions_json);
          return {
            id: row.id,
            customerId: meta.customerId || row.id,
            accountNumber: row.account_number,
            fullName: row.name,
            pin: row.pin,
            inviteToken: meta.inviteToken || meta.customerId || row.id,
            profilePhoto: row.photo || "",
            signInStampMode: meta.signInStampMode || "port_moresby",
            customStampText: meta.customStampText || "",
            accountType: meta.accountType || "Everyday Kina Saver",
            status: meta.status || "ACTIVE",
            balance: Number(row.balance || 0),
            totalInvested: Number(meta.totalInvested || 0),
            totalProfitRecovered: Number(meta.totalProfitRecovered || 0),
            pendingRecovery: Number(meta.pendingRecovery || 0),
            kycStatus: meta.kycStatus || "VERIFIED",
            branch: row.branch || "Port Moresby Harbour 101",
            province: meta.province || "National Capital District",
            phone: meta.phone || "+675 7100 0000",
            email: meta.email || "customer@pngdigital.pg",
            avatarInitials: meta.avatarInitials || "",
            favorites: Array.isArray(meta.favorites) ? meta.favorites : [],
            transactions: Array.isArray(meta.transactions) ? meta.transactions : [],
            scheduledPayments: Array.isArray(meta.scheduledPayments) ? meta.scheduledPayments : [],
            updatedAt: meta.updatedAt || new Date().toISOString()
          };
        });
        return jsonResponse({ customers });
      }

      if (request.method === "POST") {
        const body = await request.json();
        const list = Array.isArray(body.customers)
          ? body.customers
          : [body.customer || body];

        for (const c of list) {
          if (!c || !c.id || !c.accountNumber || !(c.fullName || c.name) || !c.pin) continue;

          const id = String(c.id).trim();
          const accountNumber = String(c.accountNumber).trim();
          const name = String(c.fullName || c.name).trim();
          const pin = String(c.pin).trim();
          const balance = Number(c.balance ?? 0);
          const branch = String(c.branch || "Port Moresby Harbour 101").trim();
          const photo = String(c.profilePhoto || c.photo || "");

          const payloadJson = JSON.stringify({
            customerId: String(c.customerId || id).trim(),
            inviteToken: String(c.inviteToken || c.customerId || id).trim(),
            signInStampMode: c.signInStampMode === "customer_identity" ? "customer_identity" : "port_moresby",
            customStampText: String(c.customStampText || ""),
            accountType: String(c.accountType || "Everyday Kina Saver"),
            status: c.status === "FROZEN" ? "FROZEN" : "ACTIVE",
            totalInvested: Number(c.totalInvested ?? 0),
            totalProfitRecovered: Number(c.totalProfitRecovered ?? 0),
            pendingRecovery: Number(c.pendingRecovery ?? 0),
            kycStatus: String(c.kycStatus || "VERIFIED"),
            province: String(c.province || "National Capital District"),
            phone: String(c.phone || "+675 7100 0000"),
            email: String(c.email || "customer@pngdigital.pg"),
            avatarInitials: String(c.avatarInitials || ""),
            favorites: Array.isArray(c.favorites) ? c.favorites : [],
            transactions: Array.isArray(c.transactions) ? c.transactions : [],
            scheduledPayments: Array.isArray(c.scheduledPayments) ? c.scheduledPayments : [],
            updatedAt: String(c.updatedAt || new Date().toISOString())
          });

          await env.DB.prepare(`
            INSERT INTO customers (id, account_number, name, pin, balance, branch, photo, transactions_json)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
            ON CONFLICT(id) DO UPDATE SET
              account_number = excluded.account_number,
              name = excluded.name,
              pin = excluded.pin,
              balance = excluded.balance,
              branch = excluded.branch,
              photo = excluded.photo,
              transactions_json = excluded.transactions_json
          `).bind(id, accountNumber, name, pin, balance, branch, photo, payloadJson).run();
        }

        return jsonResponse({ ok: true });
      }

      if (request.method === "DELETE") {
        const targetId = (url.searchParams.get("id") || "").trim();
        if (!targetId) return jsonResponse({ error: "Missing id" }, 400);
        await env.DB.prepare("DELETE FROM customers WHERE id = ?1").bind(targetId).run();
        return jsonResponse({ ok: true });
      }
    }

    if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  }
};

function safeParseObject(raw) {
  try {
    const parsed = JSON.parse(raw || "{}");
    if (Array.isArray(parsed)) return { transactions: parsed };
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}
