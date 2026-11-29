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

async function piRequest(path, options = {}) {
  const apiKey = process.env.PI_API_KEY;
  if (!apiKey) throw new Error("Variable serveur PI_API_KEY manquante.");

  return fetch(${API_BASE}${path}, {
    ...options,
    headers: {
      Authorization: Key ${apiKey},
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
    const { paymentId } = JSON.parse(event.body || "{}");
    if (!validPaymentId(paymentId)) {
      return reply(400, { error: "Identifiant de paiement invalide." });
    }

    // Vérifie auprès de Pi le paiement réellement créé et ses détails.
    const check = await piRequest(
      /payments/${encodeURIComponent(paymentId)}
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

    if (
      payment.status?.cancelled ||
      payment.status?.user_cancelled
    ) {
      return reply(409, { error: "Le paiement a été annulé." });
    }

    // Une approbation déjà acquise est traitée de façon idempotente.
    if (payment.status?.developer_approved === true) {
      return reply(200, { approved: true });
    }

    const approval = await piRequest(
