import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';

const row = {
  initial: { opacity: 0, x: -14, height: 0 },
  animate: { opacity: 1, x: 0, height: 'auto', transition: { type: 'spring', stiffness: 380, damping: 28 } },
  exit: { opacity: 0, x: 24, height: 0, transition: { duration: 0.18 } },
};

/** Checkbox com tique e riscado animados (R10.2). */
function Item({ task, onToggle, onRemove, badge }) {
  return (
    <motion.li layout variants={row} initial="initial" animate="animate" exit="exit" className={`todo ${task.completed ? 'is-done' : ''}`}>
      <button
        type="button"
        role="checkbox"
        aria-checked={task.completed}
        aria-label={task.title}
        className="todo-box"
        onClick={onToggle}
      >
        <svg viewBox="0 0 20 20" aria-hidden="true">
          <motion.path
            d="M4 10.5 L8.5 15 L16 5"
            fill="none"
            stroke="currentColor"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={false}
            animate={{ pathLength: task.completed ? 1 : 0, opacity: task.completed ? 1 : 0 }}
            transition={{ duration: 0.22 }}
          />
        </svg>
      </button>
      <span className="todo-text" onClick={onToggle}>
        {task.title}
        <motion.i className="todo-strike" initial={false} animate={{ scaleX: task.completed ? 1 : 0 }} transition={{ duration: 0.28, ease: 'easeOut' }} />
      </span>
      {badge}
      <button type="button" className="todo-remove" aria-label={`Remover ${task.title}`} onClick={onRemove}>
        ×
      </button>
    </motion.li>
  );
}

function AddForm({ placeholder, onAdd, label }) {
  const [text, setText] = useState('');
  return (
    <form
      className="add-form"
      onSubmit={async (e) => {
        e.preventDefault();
        const title = text.trim();
        if (!title) return;
        setText('');
        const ok = await onAdd(title);
        if (!ok) setText(title);
      }}
    >
      <input type="text" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder={placeholder} aria-label={label} />
      <button type="submit" className="btn btn--sq" aria-label={`Adicionar: ${label}`}>+</button>
    </form>
  );
}

/** Modulo de Check Diario: "As de sempre" e "Tarefas de hoje" (R10, R11). */
export default function DailyCheck({ tasks }) {
  const { state, loaded, error } = tasks;
  const doneRec = state.recurringTasks.filter((t) => t.completed).length;
  const doneDaily = state.dailyTasks.filter((t) => t.completed).length;

  return (
    <div className="daily">
      {error && <p className="banner-error" role="alert">{error} <button type="button" className="link-btn" onClick={tasks.load}>Tentar de novo</button></p>}
      <div className="daily-cols">
        <section className="daily-col" aria-label="As de sempre">
          <h3>As de sempre <small>{doneRec}/{state.recurringTasks.length}</small></h3>
          <AddForm placeholder="Novo hábito fixo…" label="Novo hábito fixo" onAdd={tasks.addRecurring} />
          <ul className="todo-list">
            <AnimatePresence initial={false} mode="popLayout">
              {state.recurringTasks.map((t) => (
                <Item key={t.id} task={t} onToggle={() => tasks.toggle('recurring', t.id)} onRemove={() => tasks.removeRecurring(t.id)} />
              ))}
            </AnimatePresence>
          </ul>
          {loaded && state.recurringTasks.length === 0 && <p className="empty">Adicione o que você faz todo dia: estudar, treinar, revisar vagas…</p>}
        </section>

        <section className="daily-col" aria-label="Tarefas de hoje">
          <h3>Tarefas de hoje <small>{doneDaily}/{state.dailyTasks.length}</small></h3>
          <AddForm placeholder="Anotar tarefa e Enter…" label="Nova tarefa de hoje" onAdd={tasks.addDaily} />
          <ul className="todo-list">
            <AnimatePresence initial={false} mode="popLayout">
              {state.dailyTasks.map((t) => (
                <Item
                  key={t.id}
                  task={t}
                  onToggle={() => tasks.toggle('daily', t.id)}
                  onRemove={() => tasks.removeDaily(t.id)}
                  badge={t.carriedOver ? <span className="badge" title="Veio do dia anterior">de ontem</span> : null}
                />
              ))}
            </AnimatePresence>
          </ul>
          {loaded && state.dailyTasks.length === 0 && <p className="empty">Nada pendente. Anote a primeira tarefa do dia.</p>}
        </section>
      </div>
    </div>
  );
}
