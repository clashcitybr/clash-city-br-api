// ============================================================
// CORS: só o site (e o app Android, que abre o mesmo site) pode
// chamar a API pelo navegador. Outras origens extras (ex.: teste no
// PC) podem ser liberadas com CORS_ORIGENS="http://localhost:5500".
// Chamadas sem navegador (curl, a própria VM) não mandam Origin e
// não são afetadas.
// ============================================================
const ORIGENS_PADRAO = ["https://clashcitybr.github.io"];

function origensPermitidas(env = process.env) {
    const extras = String(env.CORS_ORIGENS || "").split(",").map(s => s.trim().replace(/\/$/, "")).filter(Boolean);
    return new Set([...ORIGENS_PADRAO, ...extras]);
}

function criarCors(permitidas = origensPermitidas()) {
    return (req, res, next) => {
        const origem = req.headers.origin;
        res.setHeader("Vary", "Origin");
        if (origem && permitidas.has(origem)) {
            res.setHeader("Access-Control-Allow-Origin", origem);
            res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
            res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, ngrok-skip-browser-warning, x-admin-key");
            res.setHeader("Access-Control-Max-Age", "7200");   // o navegador guarda a liberação por 2h
        }
        if (req.method === "OPTIONS") return res.sendStatus(origem && permitidas.has(origem) ? 204 : 403);
        next();
    };
}

module.exports = { criarCors, origensPermitidas, ORIGENS_PADRAO };
