const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mesAnteriorBR, montarSnapshot, fecharTemporada, listarVersoes, restaurarVersao } = require("../lib/temporadas");
const { criarPrismaFalso } = require("./prisma-falso");

const silencio = () => {};
// 01/12/2026 00:05 em Brasília = 03:05 UTC
const DIA1 = new Date("2026-12-01T03:05:00Z");

function membro(tag, nome, estrelas, guerras) {
    return { tag, nome, cv: 17, status: "titular", totalEstrelas: estrelas, totalDestruicao: guerras * 180, guerras, guerrasIds: guerras ? ["w1"] : [] };
}
const membrosDoMes = () => [membro("#A", "Ana", 12, 3), membro("#B", "Bia", 8, 3), membro("#C", "Caio", 0, 0)];

// ---------- mês anterior pelo calendário de Brasília ----------
test("mesAnteriorBR: dia 1 às 00:05 de Brasília fecha o mês anterior", () => {
    assert.equal(mesAnteriorBR(DIA1), "2026-11");
});

test("mesAnteriorBR: 21:05 de Brasília do dia 30 (00:05 UTC do dia 1) ainda é novembro", () => {
    // Era isso que acontecia com a VM em UTC e o cron sem fuso: fecharia outubro
    assert.equal(mesAnteriorBR(new Date("2026-12-01T00:05:00Z")), "2026-10");
});

test("mesAnteriorBR: janeiro volta para dezembro do ano anterior", () => {
    assert.equal(mesAnteriorBR(new Date("2027-01-01T03:05:00Z")), "2026-12");
});

test("montarSnapshot deixa de fora quem não guerreou", () => {
    const s = montarSnapshot(membrosDoMes());
    assert.deepEqual(s.map(x => x.tag).sort(), ["#A", "#B"]);
    assert.equal(s.find(x => x.tag === "#A").mediaEstrelas, 4);
});

// ---------- fechamento ----------
test("primeiro fechamento: versão 1, cópia dos membros e só depois zera", async () => {
    const { prisma, db } = criarPrismaFalso({ membro: membrosDoMes() });
    const r = await fecharTemporada(prisma, { agora: DIA1, log: silencio });

    assert.equal(r.status, 200);
    assert.equal(r.corpo.versao, 1);
    assert.equal(db.temporada.length, 1);
    assert.equal(db.temporada[0].mes, "2026-11");
    assert.equal(db.temporadaVersao.length, 1);
    assert.equal(db.temporadaVersao[0].versao, 1);

    // a cópia guarda os números de ANTES de zerar
    assert.equal(db.copiaMembros.length, 1);
    assert.equal(db.copiaMembros[0].membros.find(m => m.tag === "#A").totalEstrelas, 12);
    assert.equal(db.temporadaVersao[0].copiaMembrosId, db.copiaMembros[0].id);

    // membros zerados para o mês novo
    assert.ok(db.membro.every(m => m.totalEstrelas === 0 && m.guerras === 0));
});

test("sem forcar, um mês já arquivado não é tocado", async () => {
    const { prisma, db } = criarPrismaFalso({
        membro: membrosDoMes(),
        temporada: [{ id: "t1", mes: "2026-11", snapshot: [{ tag: "#VELHO" }] }]
    });
    const r = await fecharTemporada(prisma, { agora: DIA1, log: silencio });
    assert.equal(r.status, 409);
    assert.deepEqual(db.temporada[0].snapshot, [{ tag: "#VELHO" }]);
    assert.equal(db.membro.find(m => m.tag === "#A").totalEstrelas, 12);  // não zerou
    assert.equal(db.copiaMembros.length, 0);
});

test("forcar=1 cria versão nova e guarda a antiga (que era de antes do versionamento) como versão 1", async () => {
    const { prisma, db } = criarPrismaFalso({
        membro: membrosDoMes(),
        temporada: [{ id: "t1", mes: "2026-11", snapshot: [{ tag: "#VELHO" }] }]
    });
    const r = await fecharTemporada(prisma, { agora: DIA1, forcar: true, log: silencio });
    assert.equal(r.status, 200);
    assert.equal(r.corpo.versao, 2);

    const v = [...db.temporadaVersao].sort((a, b) => a.versao - b.versao);
    assert.deepEqual(v.map(x => x.versao), [1, 2]);
    assert.deepEqual(v[0].snapshot, [{ tag: "#VELHO" }]);        // antiga preservada
    assert.equal(v[1].snapshot.length, 2);                       // nova
    assert.equal(db.temporada[0].snapshot.length, 2);            // site mostra a mais nova
});

test("forcar=1 depois de já ter zerado é recusado: não apaga o mês", async () => {
    const { prisma, db } = criarPrismaFalso({ membro: membrosDoMes() });
    await fecharTemporada(prisma, { agora: DIA1, log: silencio });
    const antes = JSON.stringify(db.temporada);

    const r = await fecharTemporada(prisma, { agora: DIA1, forcar: true, log: silencio });
    assert.equal(r.status, 400);
    assert.equal(JSON.stringify(db.temporada), antes);
    assert.equal(db.temporadaVersao.length, 1);
    assert.equal(db.copiaMembros.length, 1);
});

test("se salvar a versão falhar, os membros NÃO são zerados", async () => {
    const { prisma, db, falhar } = criarPrismaFalso({ membro: membrosDoMes() });
    falhar["temporadaVersao.create"] = true;
    await assert.rejects(fecharTemporada(prisma, { agora: DIA1, log: silencio }));
    assert.equal(db.membro.find(m => m.tag === "#A").totalEstrelas, 12);
    assert.equal(db.temporada.length, 0);
    assert.equal(db.copiaMembros.length, 1);   // a cópia já estava feita
});

test("sem membros no banco não faz nada", async () => {
    const { prisma, db } = criarPrismaFalso();
    const r = await fecharTemporada(prisma, { agora: DIA1, log: silencio });
    assert.equal(r.status, 400);
    assert.equal(db.copiaMembros.length, 0);
});

// ---------- versões e restauração ----------
test("listarVersoes mostra o resumo em ordem", async () => {
    const { prisma } = criarPrismaFalso({
        temporadaVersao: [
            { mes: "2026-11", versao: 2, snapshot: [1, 2, 3], origem: "admin" },
            { mes: "2026-11", versao: 1, snapshot: [1], origem: "cron" },
            { mes: "2026-10", versao: 1, snapshot: [], origem: "cron" }
        ]
    });
    const l = await listarVersoes(prisma, "2026-11");
    assert.deepEqual(l.map(v => [v.versao, v.participantes]), [[1, 1], [2, 3]]);
});

test("restaurarVersao volta o site para a versão escolhida sem apagar nenhuma", async () => {
    const { prisma, db } = criarPrismaFalso({
        temporada: [{ id: "t1", mes: "2026-11", snapshot: ["errado"] }],
        temporadaVersao: [
            { mes: "2026-11", versao: 1, snapshot: ["certo"], origem: "cron" },
            { mes: "2026-11", versao: 2, snapshot: ["errado"], origem: "admin" }
        ]
    });
    const r = await restaurarVersao(prisma, "2026-11", 1);
    assert.equal(r.status, 200);
    assert.equal(r.corpo.versao, 3);
    assert.deepEqual(db.temporada[0].snapshot, ["certo"]);
    assert.equal(db.temporadaVersao.length, 3);
    assert.deepEqual(db.temporadaVersao.find(v => v.versao === 2).snapshot, ["errado"]);
});

test("restaurarVersao de versão inexistente responde 404", async () => {
    const { prisma } = criarPrismaFalso();
    const r = await restaurarVersao(prisma, "2026-11", 7);
    assert.equal(r.status, 404);
});
