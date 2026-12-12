const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("path");
const { bancoEhLocal, montarExemplos, carregarExemplos, limparExemplos } = require("../lib/exemplos");
const { criarPrismaFalso } = require("./prisma-falso");

const guerra = require(path.join(__dirname, "..", "exemplos", "guerra.json"));

// ---------- trava do banco ----------
test("bancoEhLocal aceita só a própria máquina", () => {
    for (const url of [
        "mongodb://localhost:27017/clashcity-local?replicaSet=rs0&directConnection=true",
        "mongodb://127.0.0.1/x",
        "mongodb://usuario:senha@localhost:27017/x",
        "mongodb://mongo:27017/x",
        "mongodb://localhost:27017,127.0.0.1:27018/x?replicaSet=rs0"
    ]) assert.equal(bancoEhLocal(url).ok, true, url);
});

test("bancoEhLocal recusa o banco real e qualquer coisa estranha", () => {
    for (const url of [
        "mongodb+srv://USER:PASSWORD@cluster0.abcde.mongodb.net/clash",
        "mongodb://cluster0-shard-00-00.abcde.mongodb.net:27017/x",
        "mongodb://localhost:27017,cluster0.mongodb.net:27017/x",
        "mongodb://localhost.mongodb.net/x",
        "mongodb://163.176.63.240:27017/x",
        "postgres://localhost/x",
        "",
        undefined
    ]) assert.equal(bancoEhLocal(url).ok, false, String(url));
});

// ---------- montar ----------
test("montarExemplos troca as tags por #EXEMPLO e marca tudo com exemplo-", () => {
    const ex = montarExemplos(guerra);
    assert.equal(ex.membros.length, 10);
    assert.ok(ex.membros.every(m => /^#EXEMPLO\d+$/.test(m.tag)));
    assert.ok(ex.ataques.length > 0);
    assert.ok(ex.ataques.every(a => a.idAtaque.startsWith("exemplo-") && a.tagJogador.startsWith("#EXEMPLO")));
    assert.ok(ex.temporada.mes.startsWith("exemplo-"));
    assert.ok(ex.convocacao.cla.startsWith("exemplo-"));
    // a defesa aponta para as tags novas
    const defendidos = ex.guerra.opponent.members.flatMap(m => m.attacks.map(a => a.defenderTag));
    assert.ok(defendidos.every(t => t.startsWith("#EXEMPLO")));
    // o arquivo original não foi alterado
    assert.ok(guerra.clan.members[0].tag.startsWith("#NOSSO"));
});

test("montarExemplos soma estrelas e recusa arquivo que não é guerra", () => {
    const ex = montarExemplos(guerra);
    const original = guerra.clan.members.find(m => m.mapPosition === 1);
    const somadas = (original.attacks || []).reduce((n, a) => n + a.stars, 0);
    assert.equal(ex.membros.find(m => m.tag === "#EXEMPLO1").totalEstrelas, somadas);
    assert.throws(() => montarExemplos({ algo: 1 }), /clan\.members/);
});

// ---------- carregar e limpar ----------
test("carregar duas vezes não duplica; limpar apaga só os exemplos", async () => {
    const real = { tag: "#2PP", nome: "Jogador de verdade", cv: 17, status: "titular", totalEstrelas: 9, totalDestruicao: 300, guerras: 3, guerrasIds: [] };
    const { prisma, db } = criarPrismaFalso({
        membro: [real],
        temporada: [{ id: "t", mes: "2026-11", snapshot: [] }],
        ataqueRegistrado: [{ idAtaque: "#2PP_20261101T000000.000Z_1", tagJogador: "#2PP", warId: "x", estrelas: 3, destruicao: 100 }],
        convocacaoCWL: [{ cla: "principal", membros: ["#2PP"] }]
    });

    const r1 = await carregarExemplos(prisma, guerra);
    const r2 = await carregarExemplos(prisma, guerra);
    assert.deepEqual(r1, r2);
    assert.equal(db.membro.length, 11);
    assert.equal(db.ataqueRegistrado.length, 1 + r1.ataques);

    const limpou = await limparExemplos(prisma);
    assert.equal(limpou.membros, 10);
    assert.equal(limpou.ataques, r1.ataques);
    assert.equal(limpou.temporadas, 1);
    assert.equal(limpou.convocacoes, 1);

    // o que é de verdade continua lá, igual
    assert.deepEqual(db.membro.map(m => m.tag), ["#2PP"]);
    assert.deepEqual(db.temporada.map(t => t.mes), ["2026-11"]);
    assert.equal(db.ataqueRegistrado.length, 1);
    assert.deepEqual(db.convocacaoCWL.map(c => c.cla), ["principal"]);
});
