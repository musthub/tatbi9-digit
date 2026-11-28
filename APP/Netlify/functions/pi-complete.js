`APP/Netlify/functions/pi-complete.js`

const API_BASE = "https://api.minepi.com/v2";
const EXPECTED_AMOUNT = 0.5;
const EXPECTED_MEMO = "Pourboire - DiGiT Espace Culturel";

function reply(statusCode, body) {
  return {
    statusCode,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

function validPaymentId(value) {
  return typeof value === "string" &&
    /^[A-Za-z0-9_-]{1,200}$/.test(value);
}

function validTxid(value) {
  return typeof value === "string" &&
    value.length > 0 &&
    value.length <= 300;
}

async function piRequest(path, options = {}) {
  const apiKey = process.env.PI_API_KEY;
  if (!apiKey) throw new Error("Variable serveur PI_API_KEY manquante.");

  return fetch(`${API_BASE}${path}`, {
    ...options,
    headers: {
      Authorization: `Key ${apiKey}`,
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
}

exports.handler = async (event) => {
  if (event.httpMethod !== "POST") {
    return reply(405, { error: "Méthode non autorisée." });
  }

  try {
    const { paymentId, txid } = JSON.parse(event.body || "{}");

    if (!validPaymentId(paymentId) || !validTxid(txid)) {
      return reply(400, { error: "Identifiant de paiement ou transaction invalide." });
    }

    // Vérifie côté serveur le paiement avant de demander sa finalisation.
    const check = await piRequest(
      `/payments/${encodeURIComponent(paymentId)}`
    );
    if (!check.ok) {
      return reply(502, { error: "Impossible de vérifier le paiement auprès de Pi." });
    }

    const payment = await check.json();

    if (
      Number(payment.amount) !== EXPECTED_AMOUNT ||
      payment.memo !== EXPECTED_MEMO ||
      payment.metadata?.type !== "pourboire_culturel"
    ) {
      return reply(400, { error: "Les détails du paiement ne correspondent pas." });
    }

    if (payment.status?.developer_approved !== true) {
      return reply(409, { error: "Le paiement n'a pas été approuvé par le serveur." });
    }

    // Si Pi renvoie déjà un txid pour ce paiement, il doit correspondre.
    const piTxid = payment.transaction?.txid;
    if (piTxid && piTxid !== txid) {
      return reply(400, { error: "L'identifiant de transaction ne correspond pas." });
    }

    const completion = await piRequest(
      `/payments/${encodeURIComponent(paymentId)}/complete`,
      {
        method: "POST",
        body: JSON.stringify({ txid }),
      }
    );

    if (!completion.ok) {
      return reply(502, { error: "Pi n'a pas confirmé la finalisation." });
    }

    const result = await completion.json().catch(() => ({}));
    return reply(200, { completed: true, payment: result });
  } catch (error) {
    console.error("Erreur pi-complete:", error.message);
    return reply(500, { error: "Erreur serveur lors de la finalisation." });
  }
};
