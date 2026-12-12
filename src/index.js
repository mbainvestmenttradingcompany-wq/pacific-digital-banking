export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === "/api/customers") {
      if (request.method === "GET") {
        const { results } = await env.DB.prepare("SELECT * FROM customers").all();
        const customers = (results || []).map(row => ({
          id: row.id,
          accountNumber: row.account_number,
          name: row.name,
          pin: row.pin,
          balance: Number(row.balance || 0),
          branch: row.branch || "Port Moresby",
          photo: row.photo || "",
          transactions: safeParseArray(row.transactions_json)
        }));
        return jsonResponse({ customers });
      }

      if (request.method === "POST") {
        const body = await request.json();
        const c = body.customer || body;
        if (!c || !c.id || !c.accountNumber || !c.name || !c.pin) {
          return jsonResponse({ error: "Missing required customer fields" }, 400);
        }

        const id = String(c.id).trim().toUpperCase();
        const accountNumber = String(c.accountNumber).trim();
        const name = String(c.name).trim();
        const pin = String(c.pin).trim();
        const balance = Number(c.balance ?? 0);
        const branch = String(c.branch || "Port Moresby").trim();
        const photo = String(c.photo || "");
        const transactionsJson = JSON.stringify(Array.isArray(c.transactions) ? c.transactions : []);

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
        `).bind(id, accountNumber, name, pin, balance, branch, photo, transactionsJson).run();

        return jsonResponse({ ok: true, id });
      }
    }

    if (url.pathname === "/api/transfer" && request.method === "POST") {
      const { senderId, rawTarget, amount, note } = await request.json();
      const transferAmt = Number(amount);
      if (!senderId || !rawTarget || isNaN(transferAmt) || transferAmt <= 0) {
        return jsonResponse({ error: "Invalid transfer details" }, 400);
      }

      const senderRow = await env.DB.prepare("SELECT * FROM customers WHERE id = ?1")
        .bind(String(senderId).trim().toUpperCase())
        .first();
      if (!senderRow) {
        return jsonResponse({ error: "Sender account not found" }, 404);
      }

      const senderBalance = Number(senderRow.balance || 0);
      if (transferAmt > senderBalance) {
        return jsonResponse({ error: "Insufficient PGK balance" }, 400);
      }

      const nowStr = new Date().toISOString().replace("T", " ").slice(0, 16);
      const txId = "TX-" + Math.floor(100000 + Math.random() * 900000);
      const cleanTarget = String(rawTarget).trim();
      const cleanNote = String(note || "").trim();

      const nextSenderBalance = Number((senderBalance - transferAmt).toFixed(2));
      const senderTx = safeParseArray(senderRow.transactions_json);
      senderTx.unshift({
        id: txId,
        date: nowStr,
        title: `Transfer to ${cleanTarget}${cleanNote ? " — " + cleanNote : ""}`,
        type: "debit",
        amount: transferAmt
      });

      await env.DB.prepare("UPDATE customers SET balance = ?1, transactions_json = ?2 WHERE id = ?3")
        .bind(nextSenderBalance, JSON.stringify(senderTx), senderRow.id)
        .run();

      const recipientRow = await env.DB.prepare(
        "SELECT * FROM customers WHERE id != ?1 AND (account_number = ?2 OR UPPER(id) = UPPER(?2) OR LOWER(name) = LOWER(?2))"
      ).bind(senderRow.id, cleanTarget).first();

      if (recipientRow) {
        const nextRecipientBalance = Number((Number(recipientRow.balance || 0) + transferAmt).toFixed(2));
        const recipientTx = safeParseArray(recipientRow.transactions_json);
        recipientTx.unshift({
          id: txId,
          date: nowStr,
          title: `Transfer from ${senderRow.name} (${senderRow.account_number})${cleanNote ? " — " + cleanNote : ""}`,
          type: "credit",
          amount: transferAmt
        });

        await env.DB.prepare("UPDATE customers SET balance = ?1, transactions_json = ?2 WHERE id = ?3")
          .bind(nextRecipientBalance, JSON.stringify(recipientTx), recipientRow.id)
          .run();
      }

      return jsonResponse({
        ok: true,
        txId,
        date: nowStr,
        senderName: senderRow.name,
        senderAccount: senderRow.account_number,
        recipient: cleanTarget,
        amount: transferAmt,
        newBalance: nextSenderBalance,
        note: cleanNote
      });
    }

    if (env.ASSETS && typeof env.ASSETS.fetch === "function") {
      return env.ASSETS.fetch(request);
    }

    return new Response("Not found", { status: 404 });
  }
};

function safeParseArray(raw) {
  try {
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function jsonResponse(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}
