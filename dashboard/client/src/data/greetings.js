// Frases de bom dia por dia da semana (0 = domingo). Baseadas nos exemplos do doc.
export const WEEKDAYS = ['Domingo', 'Segunda-feira', 'Terça-feira', 'Quarta-feira', 'Quinta-feira', 'Sexta-feira', 'Sábado'];

export const GREETINGS = {
  0: [
    'Bom dia, campeão! Hoje é domingo, descansar também é produtividade.',
    'Ao seu dispor, meu mestre. Bom diaaa! Domingo é dia de recarregar.',
    'O que temos pra hoje??? Nada obrigatório! BOM DIAAA!',
    'Bom dia! Hoje o código espera. O café não.',
  ],
  1: [
    'Bom dia, campeão! Segunda-feira é só uma terça com ansiedade.',
    'Ao seu dispor, meu mestre. Bom diaaa! Bora começar a semana forte.',
    'O que temos pra hoje??? Uma semana inteira pela frente! BOM DIAAA!',
    'Bom dia! Respira, toma um café e escolhe a primeira vitória do dia.',
  ],
  2: [
    'Bom dia, campeão! Terça é o dia do ritmo pegando tração.',
    'Ao seu dispor, meu mestre. Bom diaaa! O plano está rodando.',
    'O que temos pra hoje??? Foco total! BOM DIAAA!',
    'Bom dia! Um passo de cada vez, mas hoje com mais firmeza.',
  ],
  3: [
    'Bom dia, campeão! Quarta é o meio do caminho: já passou do mais difícil.',
    'Ao seu dispor, meu mestre. Bom diaaa! Metade da semana já foi.',
    'O que temos pra hoje??? Tarefa riscada é tarefa vencida! BOM DIAAA!',
    'Bom dia! Hoje é dia de ajustar a rota e seguir.',
  ],
  4: [
    'Bom dia, campeão! Quinta-feira, quase lá, mas ainda tem trabalho a fazer.',
    'Ao seu dispor, meu mestre. Bom diaaa! A sexta está avistada.',
    'O que temos pra hoje??? Fechar pendências! BOM DIAAA!',
    'Bom dia! Hoje a gente adianta o que a sexta-feira agradece.',
  ],
  5: [
    'Bom dia, campeão! Sextou! Mas antes, a lista do dia.',
    'Ao seu dispor, meu mestre. Bom diaaa! Última batalha da semana.',
    'O que temos pra hoje??? Terminar bem pra descansar melhor! BOM DIAAA!',
    'Bom dia! Hoje o fim de semana está logo ali, e você está merecendo.',
  ],
  6: [
    'Bom dia, campeão! Sábado é dia de fazer o que dá prazer.',
    'Ao seu dispor, meu mestre. Bom diaaa! Hoje o ritmo é seu.',
    'O que temos pra hoje??? Treino, estudo ou descanso, você manda! BOM DIAAA!',
    'Bom dia! Bora aproveitar o sábado sem pressa e com disposição.',
  ],
};

/** Sorteia uma frase do dia, evitando repetir a anterior. */
export function pickGreeting(day, previous) {
  const list = GREETINGS[day] ?? GREETINGS[1];
  const options = list.length > 1 ? list.filter((p) => p !== previous) : list;
  return options[Math.floor(Math.random() * options.length)];
}
