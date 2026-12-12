// ============================================================
// AUTENTICAÇÃO DE ADMIN
//
// Cada admin tem a sua chave, com nome. No .env:
//   ADMIN_KEYS="carlos:chave-do-carlos,joao:chave-do-joao"
// Para tirar o acesso de uma pessoa, apague só a parte dela e
// reinicie o servidor. A antiga ADMIN_KEY continua valendo (com o
// nome "admin") enquanto existir, para nada quebrar na troca.
//
// A comparação usa crypto.timingSafeEqual sobre o hash SHA-256 das
// chaves: o tempo de resposta não entrega quantas letras estão certas.
//
// Toda ação de admin (e toda chave errada) vai para um registro em
// admin-log.jsonl: quem, o quê, quando e se deu certo.
// ============================================================
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

const NOME_VALIDO = /^[a-z0-9_.-]{2,30}$/i;

// "carlos:abc,joao:xyz" -> [{ nome: "carlos", chave: "abc" }, ...]
// Chaves curtas (menos de 12 caracteres) são ignoradas.
function lerChaves(env = process.env) {
    const lista = [];
    for (const parte of String(env.ADMIN_KEYS || "").split(",")) {
        const i = parte.indexOf(":");
        if (i < 0) continue;
        const nome = parte.slice(0, i).trim();
        const chave = parte.slice(i + 1).trim();
        if (NOME_VALIDO.test(nome) && chave.length >= 12) lista.push({ nome, chave });
    }
    if (env.ADMIN_KEY && !lista.some(k => k.chave === env.ADMIN_KEY)) {
        lista.push({ nome: "admin", chave: env.ADMIN_KEY });
    }
    return lista;
}

const hash = t => crypto.createHash("sha256").update(String(t), "utf8").digest();

// Devolve o nome do admin dono da chave, ou null.
// Compara com todas as chaves sempre (sem parar na primeira).
function quemEhOAdmin(chaveRecebida, chaves) {
    if (!chaveRecebida) return null;
    const recebida = hash(chaveRecebida);
    let dono = null;
    for (const k of chaves) {
        if (crypto.timingSafeEqual(recebida, hash(k.chave)) && dono === null) dono = k.nome;
    }
    return dono;
}

// Registro simples: uma linha JSON por ação.
function criarRegistro(arquivo) {
    return {
        arquivo,
        gravar(entrada) {
            try { fs.appendFileSync(arquivo, JSON.stringify(entrada) + "\n"); }
            catch (err) { console.error("[Admin] Não consegui gravar o registro:", err.message); }
        },
        ler(limite = 100) {
            try {
                const linhas = fs.readFileSync(arquivo, "utf8").trim().split("\n").filter(Boolean);
                return linhas.slice(-limite).reverse().map(l => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
            } catch { return []; }
        }
    };
}

function criarAutenticarAdmin({ chaves = () => lerChaves(), registro = null, agora = () => new Date() } = {}) {
    return (req, res, next) => {
        const nome = quemEhOAdmin(req.headers["x-admin-key"], chaves());
        const base = { quando: agora().toISOString(), metodo: req.method, rota: req.originalUrl || req.url };

        if (!nome) {
            registro?.gravar({ ...base, quem: null, resultado: "chave inválida", status: 401 });
            return res.status(401).json({ erro: "Não autorizado. Chave admin inválida." });
        }

        req.admin = nome;
        // Leitura (GET) não muda nada: não enche o registro.
        if (registro && req.method !== "GET" && typeof res.on === "function") {
            res.on("finish", () => registro.gravar({ ...base, quem: nome, status: res.statusCode }));
        }
        next();
    };
}

const registroAdmin = criarRegistro(path.join(__dirname, "..", "admin-log.jsonl"));
const autenticarAdmin = criarAutenticarAdmin({ registro: registroAdmin });

module.exports = { autenticarAdmin, registroAdmin, lerChaves, quemEhOAdmin, criarAutenticarAdmin, criarRegistro };
