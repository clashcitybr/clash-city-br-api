// Banco falso em memória, só com o que as funções testadas usam.
// Cada coleção é uma lista; `falhar` permite simular um erro numa etapa.
function criarPrismaFalso(inicial = {}) {
    const db = {
        membro: [], temporada: [], temporadaVersao: [], copiaMembros: [],
        ataqueAnunciado: [], ataqueBagreAnunciado: [], ataqueRegistrado: [], convocacaoCWL: [],
        ...JSON.parse(JSON.stringify(inicial))
    };
    let seq = 0;
    const falhar = {};
    const copia = x => JSON.parse(JSON.stringify(x));
    const bate = (doc, where = {}) => Object.entries(where).every(([k, v]) =>
        v && typeof v === "object" && "startsWith" in v ? String(doc[k] ?? "").startsWith(v.startsWith) : doc[k] === v);
    const checar = (nome, op) => { if (falhar[`${nome}.${op}`]) throw new Error(`falha simulada em ${nome}.${op}`); };

    const colecao = nome => ({
        async findMany({ where, orderBy } = {}) {
            checar(nome, "findMany");
            let r = db[nome].filter(d => bate(d, where));
            if (orderBy) {
                const [campo, dir] = Object.entries(orderBy)[0];
                r = [...r].sort((a, b) => (a[campo] > b[campo] ? 1 : a[campo] < b[campo] ? -1 : 0) * (dir === "desc" ? -1 : 1));
            }
            return copia(r);
        },
        async findUnique({ where }) {
            checar(nome, "findUnique");
            const d = db[nome].find(x => bate(x, where));
            return d ? copia(d) : null;
        },
        async create({ data }) {
            checar(nome, "create");
            if (nome === "temporadaVersao" && db[nome].some(v => v.mes === data.mes && v.versao === data.versao)) {
                throw new Error("Unique constraint failed: mes_versao");
            }
            const d = { id: `id${++seq}`, criadoEm: new Date(2026, 0, 1, 0, 0, seq).toISOString(), ...copia(data) };
            db[nome].push(d);
            return copia(d);
        },
        async upsert({ where, update, create }) {
            checar(nome, "upsert");
            const d = db[nome].find(x => bate(x, where));
            if (d) Object.assign(d, copia(update));
            else db[nome].push({ id: `id${++seq}`, ...copia(create) });
        },
        async updateMany({ data }) {
            checar(nome, "updateMany");
            for (const d of db[nome]) Object.assign(d, copia(data));
            return { count: db[nome].length };
        },
        async deleteMany({ where } = {}) {
            checar(nome, "deleteMany");
            const antes = db[nome].length;
            db[nome] = db[nome].filter(d => !bate(d, where));
            return { count: antes - db[nome].length };
        }
    });

    const prisma = {};
    for (const nome of Object.keys(db)) prisma[nome] = colecao(nome);
    return { prisma, db, falhar };
}

module.exports = { criarPrismaFalso };
