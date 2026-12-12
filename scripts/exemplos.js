// ============================================================
// npm run exemplos                  -> carrega exemplos/guerra.json
// npm run exemplos -- carregar ARQ  -> carrega outra guerra (ex.: uma
//                                      cópia do ultima-guerra.json da VM)
// npm run exemplos -- limpar        -> apaga só os exemplos
//
// Recusa rodar se a DATABASE_URL não for um banco local.
// ============================================================
require("dotenv").config({ path: process.env.ARQUIVO_ENV || ".env" });
const fs = require("fs");
const path = require("path");
const { bancoEhLocal, carregarExemplos, limparExemplos } = require("../lib/exemplos");

async function main() {
    const [comando = "carregar", arquivo] = process.argv.slice(2);
    if (!["carregar", "limpar"].includes(comando)) {
        console.error(`Comando desconhecido: ${comando}. Use "carregar" ou "limpar".`);
        process.exit(1);
    }

    const local = bancoEhLocal(process.env.DATABASE_URL);
    if (!local.ok) {
        console.error(`RECUSADO: ${local.motivo}`);
        console.error("Este script só grava num MongoDB da sua máquina (veja \"Rodar localmente\" no README).");
        process.exit(2);
    }

    const { PrismaClient } = require("@prisma/client");
    const prisma = new PrismaClient();
    try {
        if (comando === "limpar") {
            const r = await limparExemplos(prisma);
            console.log(`Exemplos apagados: ${r.membros} membros, ${r.ataques} ataques, ${r.temporadas} meses no histórico, ${r.versoes} versões, ${r.convocacoes} convocações.`);
        } else {
            const caminho = path.resolve(arquivo || path.join(__dirname, "..", "exemplos", "guerra.json"));
            const guerra = JSON.parse(fs.readFileSync(caminho, "utf8"));
            const r = await carregarExemplos(prisma, guerra);
            console.log(`Exemplos carregados de ${path.basename(caminho)}: ${r.membros} membros, ${r.ataques} ataques, histórico "${r.mes}".`);
        }
    } finally {
        await prisma.$disconnect();
    }
}

main().catch(err => { console.error("Erro:", err.message); process.exit(1); });
