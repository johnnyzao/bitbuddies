const pools = {
  common: {
    f: ['Maria', 'Leonor', 'Matilde', 'Beatriz', 'Carolina', 'Mariana', 'Sofia', 'Inês', 'Francisca',
      'Margarida', 'Rita', 'Joana', 'Raquel', 'Catarina', 'Sara', 'Daniela', 'Clara', 'Alice',
      'Laura', 'Teresa', 'Helena', 'Isabel', 'Cristina', 'Sílvia', 'Patrícia', 'Diana', 'Bárbara'],
    m: ['Francisco', 'João', 'Miguel', 'Pedro', 'Tiago', 'Gonçalo', 'Martim', 'Rodrigo', 'Duarte',
      'Santiago', 'Gabriel', 'Guilherme', 'Diogo', 'Rafael', 'André', 'Ricardo', 'Bruno', 'António',
      'Manuel', 'José', 'Luís', 'Carlos', 'Paulo', 'Hugo', 'David', 'Filipe', 'Jorge', 'Henrique'],
  },
  traditional: {
    f: ['Adelaide', 'Adélia', 'Albertina', 'Alice Maria', 'Amália', 'Anabela', 'Aurora', 'Bernardete',
      'Conceição', 'Custódia', 'Deolinda', 'Emília', 'Eugénia', 'Fátima', 'Filomena', 'Florbela',
      'Gracinda', 'Graça', 'Guilhermina', 'Ilda', 'Laurinda', 'Lurdes', 'Manuela', 'Palmira',
      'Quitéria', 'Rosa', 'Rute', 'Sónia', 'Suzete', 'Zulmira'],
    m: ['Adelino', 'Aires', 'Alberto', 'Alfredo', 'Amadeu', 'Aníbal', 'Armando', 'Artur', 'Augusto',
      'Baltasar', 'Bernardo', 'Camilo', 'Celestino', 'Domingos', 'Duarte Miguel', 'Edgar', 'Eduardo',
      'Emílio', 'Fernando', 'Gil', 'Horácio', 'Joaquim', 'Lourenço', 'Norberto', 'Olavo', 'Orlando',
      'Óscar', 'Salvador', 'Teodoro', 'Vítor'],
  },
  rare: {
    f: ['Açucena', 'Almerinda', 'Anunciação', 'Assunção', 'Belmira', 'Benvinda', 'Brígida', 'Chica',
      'Cremilde', 'Efigénia', 'Eleutéria', 'Engrácia', 'Ermelinda', 'Escolástica', 'Eufémia', 'Felismina',
      'Genoveva', 'Hermínia', 'Idalina', 'Isilda', 'Jacinta', 'Lelé', 'Ludovina', 'Micas', 'Otilina',
      'Piedade', 'Rosinda', 'Sãozinha', 'Urraca', 'Zézinha'],
    m: ['Agapito', 'Apolinário', 'Arquimedes', 'Bastião', 'Belarmino', 'Bonifácio', 'Casimiro', 'Cesário',
      'Crisóstomo', 'Eleutério', 'Epifânio', 'Ernâni', 'Eustáquio', 'Felisberto', 'Florêncio', 'Gervásio',
      'Hermengildo', 'Hermenegildo', 'Inocêncio', 'Isidoro', 'Jacinto', 'Leocádio', 'Licínio', 'Manel',
      'Matusalém', 'Nélito', 'Pantaleão', 'Serafim', 'Tristão', 'Zé Tó'],
  },
} as const;

export type NameStyle = 'mixed' | keyof typeof pools;

const mix = ['common', 'common', 'common', 'common', 'traditional', 'traditional', 'rare'] as const;

export function suggestCharacterName(
  look: 'f' | 'm',
  excluded: Iterable<string>,
  style: NameStyle = 'mixed',
): string | undefined {
  const normalize = (name: string) => name.normalize('NFC').trim().toLocaleLowerCase('pt-PT');
  const blocked = new Set(Array.from(excluded, normalize));
  const candidates = Object.fromEntries(
    Object.entries(pools).map(([group, variants]) => [group, variants[look].filter(name => !blocked.has(normalize(name)))]),
  );
  const available = (style === 'mixed' ? mix : [style]).filter(group => candidates[group].length > 0);
  if (!available.length) return;
  const group = available[Math.floor(Math.random() * available.length)];
  const names = candidates[group];
  return names[Math.floor(Math.random() * names.length)];
}
