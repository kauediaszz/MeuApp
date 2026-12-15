import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { COLUMNS, cleanFields, createBoardStore } from '../services/board.js';

describe('cleanFields', () => {
  it('limpa e limita campos; titulo e obrigatorio', () => {
    expect(cleanFields({ title: '  Fazer  \n proposta ', description: ' texto ', client: ' Acme ', dueDate: '2026-12-31' })).toEqual({ title: 'Fazer proposta', description: 'texto', client: 'Acme', dueDate: '2026-12-31', labels: [] });
    expect(cleanFields({ title: 'x'.repeat(300) }).title).toHaveLength(120);
    expect(() => cleanFields({ title: '   ' })).toThrow(/título/);
  });
  it('prazo: aceita vazio, recusa formato e datas que nao existem', () => {
    expect(cleanFields({ title: 'a', dueDate: '' }).dueDate).toBe('');
    expect(() => cleanFields({ title: 'a', dueDate: '31/12/2026' })).toThrow(/Prazo/);
    expect(() => cleanFields({ title: 'a', dueDate: '2026-02-30' })).toThrow(/Prazo/);
  });
  it('atualizacao parcial so valida o que veio', () => {
    expect(cleanFields({ client: 'Beta' }, { partial: true })).toEqual({ client: 'Beta' });
    expect(() => cleanFields({ title: '' }, { partial: true })).toThrow(/título/);
  });
});

describe('board store', () => {
  let dir;
  let file;
  const store = () => createBoardStore({ file });
  const titles = (b, col) => b.cards.filter((c) => c.column === col).map((c) => c.title);

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'meuapp-board-'));
    file = path.join(dir, 'board.json');
  });
  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('tem as 4 colunas pedidas e comeca vazio, sem criar arquivo', async () => {
    const b = await store().get();
    expect(b.columns.map((c) => c.title)).toEqual(['Tarefas', 'Em execução', 'Fila para finalização', 'Finalizado']);
    expect(COLUMNS.map((c) => c.id)).toEqual(['todo', 'doing', 'review', 'done']);
    expect(b.cards).toEqual([]);
    await expect(fs.access(file)).rejects.toThrow();
  });

  it('adiciona, edita e exclui cards (persistindo em disco)', async () => {
    const s = store();
    let b = await s.add({ title: 'Landing page', description: 'Home e contato', client: 'Acme', dueDate: '2026-12-20' });
    const card = b.cards[0];
    expect(card).toMatchObject({ column: 'todo', client: 'Acme', dueDate: '2026-12-20' });
    b = await s.add({ title: 'Logo' }, 'doing');
    expect(titles(b, 'doing')).toEqual(['Logo']);

    b = await s.update(card.id, { title: 'Landing page v2', client: 'Beta', dueDate: '' });
    expect(b.cards.find((c) => c.id === card.id)).toMatchObject({ title: 'Landing page v2', client: 'Beta', dueDate: '', description: 'Home e contato' });
    expect(await createBoardStore({ file }).get()).toMatchObject({ cards: expect.arrayContaining([expect.objectContaining({ title: 'Landing page v2' })]) });

    b = await s.remove(card.id);
    expect(b.cards.map((c) => c.title)).toEqual(['Logo']);
  });

  it('mover entre colunas e reordenar dentro da coluna', async () => {
    const s = store();
    for (const t of ['A', 'B', 'C']) await s.add({ title: t });
    let b = await s.get();
    const id = (t) => b.cards.find((c) => c.title === t).id;

    b = await s.move(id('A'), 'doing', 0);
    expect(titles(b, 'todo')).toEqual(['B', 'C']);
    expect(titles(b, 'doing')).toEqual(['A']);

    b = await s.move(id('C'), 'doing', 0); // entra no topo
    expect(titles(b, 'doing')).toEqual(['C', 'A']);
    b = await s.move(id('B'), 'doing', 1); // no meio
    expect(titles(b, 'doing')).toEqual(['C', 'B', 'A']);
    b = await s.move(id('C'), 'doing', 99); // indice grande = final
    expect(titles(b, 'doing')).toEqual(['B', 'A', 'C']);
    b = await s.move(id('A'), 'doing', 0); // reordenar na mesma coluna
    expect(titles(b, 'doing')).toEqual(['A', 'B', 'C']);
    b = await s.move(id('B'), 'done', 0); // para coluna vazia
    expect(titles(b, 'done')).toEqual(['B']);
    expect(b.cards).toHaveLength(3);
  });

  it('erros: card inexistente, coluna invalida, titulo vazio', async () => {
    const s = store();
    await expect(s.update('nao-existe', { title: 'x' })).rejects.toThrow(/não encontrado/);
    await expect(s.remove('nao-existe')).rejects.toThrow(/não encontrado/);
    await expect(s.add({ title: 'ok' }, 'xyz')).rejects.toThrow(/Coluna/);
    const b = await s.add({ title: 'ok' });
    await expect(s.move(b.cards[0].id, 'xyz', 0)).rejects.toThrow(/Coluna/);
    await expect(s.add({ title: '' })).rejects.toThrow(/título/);
  });

  it('arquivo corrompido: quadro vazio e copia em .bak', async () => {
    await fs.writeFile(file, '{ quebrado');
    expect((await store().get()).cards).toEqual([]);
    expect(await fs.readFile(`${file}.bak`, 'utf8')).toBe('{ quebrado');
  });

  it('descarta cards sem id e resgata card de coluna inexistente na primeira coluna (sem perder dados)', async () => {
    await fs.writeFile(file, JSON.stringify({ cards: [{ id: 'a', title: 'Bom', column: 'doing', dueDate: 'lixo' }, { id: 'b', title: 'Coluna ruim', column: 'zzz' }, { title: 'sem id', column: 'todo' }] }));
    const b = await store().get();
    expect(b.cards.map((c) => [c.title, c.column])).toEqual([['Bom', 'doing'], ['Coluna ruim', 'todo']]);
    expect(b.cards[0]).toMatchObject({ dueDate: '', labels: [] });
  });

  it('formato antigo (so cards) ganha as 4 colunas padrao e nenhuma etiqueta', async () => {
    await fs.writeFile(file, JSON.stringify({ cards: [{ id: 'a', title: 'Velho', column: 'doing' }] }));
    const b = await store().get();
    expect(b.columns.map((c) => c.id)).toEqual(['todo', 'doing', 'review', 'done']);
    expect(b.labels).toEqual([]);
    expect(b.palette).toHaveLength(10);
    expect(b.cards[0]).toMatchObject({ title: 'Velho', column: 'doing', labels: [] });
  });

  describe('colunas', () => {
    it('adiciona, renomeia e reordena colunas; novos cards e movimentos usam as colunas novas', async () => {
      const s = store();
      let b = await s.addColumn('  Aguardando   cliente ');
      const col = b.columns[4];
      expect(col.title).toBe('Aguardando cliente');
      expect(col.id).not.toMatch(/^(todo|doing|review|done)$/);

      b = await s.renameColumn(col.id, 'Bloqueado');
      expect(b.columns[4].title).toBe('Bloqueado');

      b = await s.add({ title: 'Cartao novo' }, col.id);
      expect(b.cards[0].column).toBe(col.id);
      b = await s.add({ title: 'Outro' });
      b = await s.move(b.cards[1].id, col.id, 0);
      expect(titles(b, col.id)).toEqual(['Outro', 'Cartao novo']);

      b = await s.moveColumn(col.id, 0);
      expect(b.columns.map((c) => c.title)).toEqual(['Bloqueado', 'Tarefas', 'Em execução', 'Fila para finalização', 'Finalizado']);
      b = await s.moveColumn(col.id, 99); // indice grande = ultima
      expect(b.columns[4].id).toBe(col.id);
      expect(await createBoardStore({ file }).get()).toMatchObject({ columns: expect.arrayContaining([expect.objectContaining({ title: 'Bloqueado' })]) }); // persistiu
    });

    it('excluir coluna manda os cards para o fim da primeira coluna restante', async () => {
      const s = store();
      await s.add({ title: 'Na 1a' });
      await s.add({ title: 'Na 2a A' }, 'doing');
      let b = await s.add({ title: 'Na 2a B' }, 'doing');
      b = await s.removeColumn('doing');
      expect(b.columns.map((c) => c.id)).toEqual(['todo', 'review', 'done']);
      expect(titles(b, 'todo')).toEqual(['Na 1a', 'Na 2a A', 'Na 2a B']);
      expect(b.cards).toHaveLength(3);
    });

    it('valida: nome obrigatorio, coluna inexistente, ultima coluna nao pode ser excluida, limite de colunas', async () => {
      const s = store();
      await expect(s.addColumn('   ')).rejects.toThrow(/nome/);
      await expect(s.renameColumn('nao-existe', 'x')).rejects.toThrow(/Coluna não encontrada/);
      await expect(s.removeColumn('nao-existe')).rejects.toThrow(/Coluna não encontrada/);
      await s.removeColumn('todo');
      await s.removeColumn('doing');
      await s.removeColumn('review');
      await expect(s.removeColumn('done')).rejects.toThrow(/pelo menos uma coluna/);
      for (let i = 0; i < 11; i += 1) await s.addColumn(`C${i}`); // 1 + 11 = 12
      await expect(s.addColumn('C12')).rejects.toThrow(/Limite de 12/);
    });

    it('sem a coluna "todo", um card novo sem coluna vai para a primeira', async () => {
      const s = store();
      await s.removeColumn('todo');
      const b = await s.add({ title: 'Solto' });
      expect(b.cards[0].column).toBe('doing');
    });
  });

  describe('etiquetas', () => {
    it('cada etiqueta nova ganha uma cor diferente da paleta ate acabar', async () => {
      const s = store();
      let b;
      for (const n of ['Urgente', 'Cliente', 'Bug']) b = await s.addLabel({ name: n });
      expect(b.labels.map((l) => l.color)).toEqual(['green', 'yellow', 'orange']);
      b = await s.addLabel({ name: 'Escolhida', color: 'pink' });
      expect(b.labels[3].color).toBe('pink');
      for (let i = 0; i < 6; i += 1) b = await s.addLabel({ name: `E${i}` }); // 10 cores no total
      expect(new Set(b.labels.map((l) => l.color)).size).toBe(10);
    });

    it('card guarda etiquetas existentes (ignora ids desconhecidos e repetidos) e edita depois', async () => {
      const s = store();
      let b = await s.addLabel({ name: 'Urgente', color: 'red' });
      b = await s.addLabel({ name: 'Design', color: 'purple' });
      const [urgente, design] = b.labels;
      b = await s.add({ title: 'Card', labels: [urgente.id, urgente.id, 'fantasma', design.id] });
      expect(b.cards[0].labels).toEqual([urgente.id, design.id]);
      b = await s.update(b.cards[0].id, { labels: [design.id] });
      expect(b.cards[0].labels).toEqual([design.id]);
      b = await s.update(b.cards[0].id, { title: 'So titulo' }); // nao mexe nas etiquetas
      expect(b.cards[0].labels).toEqual([design.id]);
    });

    it('renomear/recolorir reflete nos cards; excluir tira a etiqueta de todos os cards', async () => {
      const s = store();
      let b = await s.addLabel({ name: 'Antiga', color: 'blue' });
      const id = b.labels[0].id;
      await s.add({ title: 'A', labels: [id] });
      b = await s.add({ title: 'B', labels: [id] });
      b = await s.updateLabel(id, { name: 'Nova', color: 'lime' });
      expect(b.labels[0]).toMatchObject({ name: 'Nova', color: 'lime' });
      b = await s.removeLabel(id);
      expect(b.labels).toEqual([]);
      expect(b.cards.map((c) => c.labels)).toEqual([[], []]);
    });

    it('valida nome, cor e inexistentes', async () => {
      const s = store();
      await expect(s.addLabel({ name: '  ' })).rejects.toThrow(/nome/);
      await expect(s.addLabel({ name: 'x', color: 'azul-bebe' })).rejects.toThrow(/Cor/);
      await expect(s.updateLabel('nao-existe', { name: 'x' })).rejects.toThrow(/Etiqueta não encontrada/);
      await expect(s.removeLabel('nao-existe')).rejects.toThrow(/Etiqueta não encontrada/);
    });
  });

  describe('Concluidos (arquivo automatico)', () => {
    const DAY = 24 * 60 * 60 * 1000;
    let clock;
    const timed = (days) => createBoardStore({ file, now: () => new Date(clock), archiveAfterDays: days });
    beforeEach(() => {
      clock = Date.parse('2026-03-01T12:00:00Z');
    });

    it('a visao traz o arquivo fora de columns', async () => {
      const b = await store().get();
      expect(b.archive).toEqual({ id: 'archive', title: 'Conclu\u00eddos' });
      expect(b.archiveAfterDays).toBe(5);
      expect(b.columns.some((c) => c.id === 'archive')).toBe(false);
    });

    it('arquiva o card que ficou 5 dias em Finalizado e nao antes', async () => {
      const s = timed();
      await s.add({ title: 'feito' }, 'done');
      await s.add({ title: 'outro' }, 'doing');
      clock += 5 * DAY - 1000;
      expect(titles(await s.get(), 'archive')).toEqual([]);
      clock += 1000;
      const b = await s.get();
      expect(titles(b, 'archive')).toEqual(['feito']);
      expect(titles(b, 'done')).toEqual([]);
      expect(titles(b, 'doing')).toEqual(['outro']);
    });

    it('so mexe em Finalizado e e idempotente', async () => {
      const s = timed();
      await s.add({ title: 'feito' }, 'done');
      await s.add({ title: 'fazendo' }, 'doing');
      clock += 30 * DAY;
      expect(await s.sweep()).toBe(1);
      expect(await s.sweep()).toBe(0);
      expect(titles(await s.get(), 'doing')).toEqual(['fazendo']);
    });

    it('editar o card nao reinicia a contagem, mover para fora e de volta reinicia', async () => {
      const s = timed();
      const { cards } = await s.add({ title: 'feito' }, 'done');
      clock += 4 * DAY;
      await s.update(cards[0].id, { title: 'feito 2' });
      clock += 1 * DAY;
      expect(titles(await s.get(), 'archive')).toEqual(['feito 2']);

      const s2 = timed();
      await fs.rm(file);
      const c = (await s2.add({ title: 'volta' }, 'done')).cards[0];
      clock += 4 * DAY;
      await s2.move(c.id, 'doing', 0);
      await s2.move(c.id, 'done', 0);
      clock += 4 * DAY;
      expect(titles(await s2.get(), 'done')).toEqual(['volta']);
    });

    it('arquivo sem columnSince usa a ultima edicao', async () => {
      const old = new Date(clock - 6 * DAY).toISOString();
      await fs.writeFile(file, JSON.stringify({ cards: [{ id: 'a', title: 'antigo', column: 'done', createdAt: old, updatedAt: old }] }));
      expect(titles(await timed().get(), 'archive')).toEqual(['antigo']);
    });

    it('move manual para Concluidos e de volta; coluna invalida segue recusada', async () => {
      const s = store();
      const c = (await s.add({ title: 'x' })).cards[0];
      expect(titles(await s.move(c.id, 'archive', 0), 'archive')).toEqual(['x']);
      expect(titles(await s.move(c.id, 'todo', 0), 'todo')).toEqual(['x']);
      await expect(s.move(c.id, 'nope', 0)).rejects.toThrow(/Coluna inv/);
    });

    it('excluir coluna nao arquiva os cards e o arquivo nao pode virar coluna do usuario', async () => {
      const s = timed();
      const col = (await s.addColumn('Extra')).columns.at(-1);
      await s.add({ title: 'no extra' }, col.id);
      clock += 10 * DAY;
      const b = await s.removeColumn(col.id);
      expect(titles(b, 'archive')).toEqual([]);
      expect(b.cards).toHaveLength(1);
      await fs.writeFile(file, JSON.stringify({ columns: [{ id: 'archive', title: 'Fake' }, { id: 'a', title: 'A' }], cards: [] }));
      expect((await s.get()).columns.map((x) => x.id)).toEqual(['a']);
    });

    it('sem coluna Finalizado nada e arquivado', async () => {
      const s = timed();
      await fs.writeFile(file, JSON.stringify({ columns: [{ id: 'a', title: 'A' }], cards: [{ id: '1', title: 't', column: 'a', createdAt: new Date(0).toISOString() }] }));
      expect(await s.sweep()).toBe(0);
    });
  });

  it('criacoes simultaneas nao se perdem', async () => {
    const s = store();
    await Promise.all(Array.from({ length: 20 }, (_, i) => s.add({ title: `c${i}` })));
    expect((await s.get()).cards).toHaveLength(20);
    expect((await fs.readdir(dir)).filter((f) => f.endsWith('.tmp'))).toEqual([]);
  });
});
