// Public campaign values only. Never copy account, project or session parameters.
export function launchLinks(params, state) {
  const via = params.get('via') === 'circuit' ? 'circuit' : 'site';
  const lang = state.lang === 'en' ? 'en' : 'pt';
  const q = new URLSearchParams({ via, lang });
  const price = params.get('pilot');
  const pilot = ['9', '15', '39'].includes(price) ? price : null;
  if (pilot) q.set('pilot', pilot);
  const demo = 'demo/?mock=1&sessions=5&seed=9&' + q;
  q.set('theme', state.theme === 'dia' ? 'dia' : 'noite');
  return { via, lang, pilot, demo, install: 'instalar.html?' + q, home: 'index.html?' + q };
}

export function localDay(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('-');
}

export function pilotCopy({ pilot, lang }) {
  if (!['9', '15', '39'].includes(pilot)) return;
  const setup = pilot === '39';
  return lang === 'en' ? {
    title: 'Optional pilot survey',
    offer: setup ? 'Guided installation · €39 once' : 'Managed access to your computer · €' + pilot + '/month',
    terms: 'Your local office stays free. Keep your computer on for remote use. Engine charges are separate. This is a proposal. No booking, payment or automatic submission.',
    stage: 'How far did you get?',
    stages: ['Visited the site', 'Saw a demo receipt', 'Installed locally', 'Connected a real agent', 'Used it again on another day'],
    decision: 'Would you try this at that price?',
    yes: 'Yes, on this date', no: 'No', date: 'Proposed date',
    submit: 'Prepare reply', copy: 'Copy reply', copied: 'Copied', manual: 'Select and copy the reply below.',
    share: 'Share the reply yourself with the person who invited you if you wish.',
  } : {
    title: 'Inquérito opcional sobre o piloto',
    offer: setup ? 'Instalação assistida · 39 € uma vez' : 'Acesso gerido ao teu computador · ' + pilot + ' €/mês',
    terms: 'O escritório local continua gratuito. Mantém o computador ligado para o acesso remoto. Os custos dos motores são à parte. É uma proposta. Não há reserva, cobrança ou envio automático.',
    stage: 'Até onde chegaste?',
    stages: ['Visitei o site', 'Vi um recibo na demo', 'Instalei localmente', 'Liguei um agente real', 'Voltei a usar noutro dia'],
    decision: 'Experimentarias por este preço?',
    yes: 'Sim, nesta data', no: 'Não', date: 'Data proposta',
    submit: 'Preparar resposta', copy: 'Copiar resposta', copied: 'Copiada', manual: 'Seleciona e copia a resposta abaixo.',
    share: 'Se quiseres, partilha tu a resposta com quem te convidou.',
  };
}

export function pilotResponse(links, { stage, choice, date }, today = localDay()) {
  const copy = pilotCopy(links);
  if (!copy || !/^[0-4]$/.test(stage) || !['yes', 'no'].includes(choice)) return;
  if (choice === 'yes') {
    const day = new Date(date + 'T00:00:00Z');
    if (!Number.isFinite(day.getTime()) || date < today || day.toISOString().slice(0, 10) !== date) return;
  }
  return ['BitBuddies', links.via, copy.offer, copy.stages[stage],
    choice === 'yes' ? copy.yes + ' · ' + date : copy.no].join(' | ');
}
