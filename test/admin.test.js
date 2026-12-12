const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { lerChaves, quemEhOAdmin, criarAutenticarAdmin, criarRegistro } = require("../lib/admin");
const { criarCors } = require("../lib/cors");

// ---------- chaves ----------
test("lerChaves lê nome:chave e ignora entradas ruins", () => {
    const k = lerChaves({ ADMIN_KEYS: "carlos:chave-longa-do-carlos, joao:outra-chave-longa ,semdoispontos,ze:curta,:sem-nome-xxxxxxxx" });
    assert.deepEqual(k, [
        { nome: "carlos", chave: "chave-longa-do-carlos" },
        { nome: "joao", chave: "outra-chave-longa" }
    ]);
});

test("lerChaves mantém a ADMIN_KEY antiga com o nome admin", () => {
    const k = lerChaves({ ADMIN_KEYS: "carlos:chave-longa-do-carlos", ADMIN_KEY: "velha" });
    assert.deepEqual(k.map(x => x.nome), ["carlos", "admin"]);
    assert.deepEqual(lerChaves({}), []);
});

test("quemEhOAdmin devolve o dono da chave ou null", () => {
    const chaves = [{ nome: "carlos", chave: "chave-longa-do-carlos" }, { nome: "joao", chave: "outra-chave-longa" }];
    assert.equal(quemEhOAdmin("outra-chave-longa", chaves), "joao");
    assert.equal(quemEhOAdmin("chave-longa-do-carlos", chaves), "carlos");
    assert.equal(quemEhOAdmin("chave-longa-do-carlo", chaves), null);   // tamanho diferente não quebra
    assert.equal(quemEhOAdmin("", chaves), null);
    assert.equal(quemEhOAdmin(undefined, chaves), null);
    assert.equal(quemEhOAdmin("qualquer", []), null);
});

// ---------- middleware + registro ----------
function respostaFalsa() {
    const ouvintes = {};
    return {
        statusCode: 200,
        corpo: null,
        status(c) { this.statusCode = c; return this; },
        json(b) { this.corpo = b; ouvintes.finish?.(); return this; },
        on(ev, fn) { ouvintes[ev] = fn; }
    };
}

function preparar() {
    const pasta = fs.mkdtempSync(path.join(os.tmpdir(), "admin-"));
    const registro = criarRegistro(path.join(pasta, "admin-log.jsonl"));
    const autenticar = criarAutenticarAdmin({
        chaves: () => [{ nome: "carlos", chave: "chave-longa-do-carlos" }],
        registro,
        agora: () => new Date("2026-12-12T12:00:00Z")
    });
    return { registro, autenticar };
}

test("chave certa: passa, marca quem é e registra a ação de escrita", () => {
    const { registro, autenticar } = preparar();
    const req = { method: "POST", originalUrl: "/cwl/principal", headers: { "x-admin-key": "chave-longa-do-carlos" } };
    const res = respostaFalsa();
    let passou = false;
    autenticar(req, res, () => { passou = true; });
    assert.ok(passou);
    assert.equal(req.admin, "carlos");
    res.status(200).json({ ok: true });   // a rota respondeu
    assert.deepEqual(registro.ler(), [{ quando: "2026-12-12T12:00:00.000Z", metodo: "POST", rota: "/cwl/principal", quem: "carlos", status: 200 }]);
});

test("chave certa em GET passa sem encher o registro", () => {
    const { registro, autenticar } = preparar();
    const res = respostaFalsa();
    autenticar({ method: "GET", url: "/admin/verificar", headers: { "x-admin-key": "chave-longa-do-carlos" } }, res, () => {});
    res.json({ ok: true });
    assert.deepEqual(registro.ler(), []);
});

test("chave errada: 401 e fica registrada", () => {
    const { registro, autenticar } = preparar();
    const res = respostaFalsa();
    let passou = false;
    autenticar({ method: "POST", url: "/fechar-temporada", headers: { "x-admin-key": "chute" } }, res, () => { passou = true; });
    assert.equal(passou, false);
    assert.equal(res.statusCode, 401);
    const [r] = registro.ler();
    assert.equal(r.quem, null);
    assert.equal(r.resultado, "chave inválida");
});

test("registro.ler traz o mais novo primeiro e respeita o limite", () => {
    const { registro } = preparar();
    for (let i = 1; i <= 5; i++) registro.gravar({ n: i });
    assert.deepEqual(registro.ler(2), [{ n: 5 }, { n: 4 }]);
});

// ---------- CORS ----------
function chamarCors(origem, metodo = "GET") {
    const cabecalhos = {};
    let status = null, passou = false;
    const res = { setHeader(k, v) { cabecalhos[k] = v; }, sendStatus(c) { status = c; } };
    criarCors(new Set(["https://clashcitybr.github.io"]))({ method: metodo, headers: origem ? { origin: origem } : {} }, res, () => { passou = true; });
    return { cabecalhos, status, passou };
}

test("CORS libera o site", () => {
    const r = chamarCors("https://clashcitybr.github.io");
    assert.equal(r.cabecalhos["Access-Control-Allow-Origin"], "https://clashcitybr.github.io");
    assert.ok(r.passou);
    assert.equal(chamarCors("https://clashcitybr.github.io", "OPTIONS").status, 204);
});

test("CORS não libera outro site", () => {
    const r = chamarCors("https://site-estranho.com");
    assert.equal(r.cabecalhos["Access-Control-Allow-Origin"], undefined);
    assert.equal(chamarCors("https://site-estranho.com", "OPTIONS").status, 403);
});

test("CORS não atrapalha chamadas sem navegador (sem Origin)", () => {
    const r = chamarCors(undefined);
    assert.ok(r.passou);
    assert.equal(r.cabecalhos["Access-Control-Allow-Origin"], undefined);
});
