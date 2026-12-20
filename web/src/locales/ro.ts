import type { Messages } from './en'

const ro: Messages = {
  app: { name: 'ORDER', loading: 'Se încarcă…', offline: 'Serverul nu răspunde. Tunelul sau VPN-ul e pornit?', retry: 'Reîncearcă' },
  nav: { dashboard: 'Panou', tasks: 'Sarcini', settings: 'Setări', admin: 'Utilizatori' },
  common: {
    save: 'Salvează', cancel: 'Anulează', delete: 'Șterge', confirmDelete: 'Sigur ștergi?', add: 'Adaugă', close: 'Închide',
    edit: 'Editează', saved: 'Salvat',
  },
  auth: {
    setupTitle: 'Bun venit în ORDER',
    setupIntro: 'Creează primul cont. El devine administratorul, care creează conturile pentru ceilalți.',
    setupButton: 'Creează contul de administrator',
    loginTitle: 'Autentificare',
    loginButton: 'Intră în cont',
    username: 'Nume de utilizator',
    usernameHint: '3–32 caractere: litere mici, cifre, . _ -',
    displayName: 'Nume',
    password: 'Parolă',
    passwordHint: 'Cel puțin 8 caractere',
    logout: 'Ieși din cont',
  },
  dashboard: {
    morning: 'Bună dimineața, {{name}}', afternoon: 'Bună ziua, {{name}}', evening: 'Bună seara, {{name}}',
    today: 'Azi', upcoming: 'Urmează', activity: 'Activitate', allTasks: 'Toate sarcinile →',
    nothingToday: 'Nimic de făcut azi. Bucură-te.', nothingUpcoming: 'Nimic programat.',
  },
  heatmap: {
    total_one: '{{count}} acțiune în această perioadă', total_few: '{{count}} acțiuni în această perioadă',
    total_other: '{{count}} de acțiuni în această perioadă',
    currentStreak: 'Serie curentă', longestStreak: 'Cea mai lungă serie',
    days_one: '{{count}} zi', days_few: '{{count}} zile', days_other: '{{count}} de zile',
    cell_one: '{{count}} acțiune pe {{date}}', cell_few: '{{count}} acțiuni pe {{date}}', cell_other: '{{count}} de acțiuni pe {{date}}',
    allModules: 'Tot', less: 'Mai puțin', more: 'Mai mult',
  } as Messages['heatmap'],
  modules: { todo: 'Sarcini', calendar: 'Calendar', finance: 'Finanțe', notes: 'Notițe', journal: 'Jurnal' },
  tasks: {
    views: { today: 'Azi', upcoming: 'Următoarele', inbox: 'Inbox', all: 'Toate deschise', done: 'Terminate' },
    lists: 'Liste', newList: 'Listă nouă', listName: 'Numele listei', deleteList: 'Șterge lista',
    deleteListHint: 'Sarcinile ei ajung în Inbox.',
    quickAdd: 'Adaugă o sarcină… (#etichetă pentru etichete)',
    empty: 'Nicio sarcină aici.',
    title: 'Titlu', notes: 'Notițe', due: 'Termen', noDate: 'Fără dată', list: 'Listă', inbox: 'Inbox',
    priority: 'Prioritate', priorities: ['Fără', 'Mică', 'Medie', 'Mare'],
    tags: 'Etichete', tagsHint: 'Separate prin virgulă',
    repeat: 'Repetă', every: 'la fiecare',
    repeats: { none: 'Niciodată', daily: 'Zilnic', weekly: 'Săptămânal', monthly: 'Lunar', yearly: 'Anual' },
    units: { daily: 'zile', weekly: 'săptămâni', monthly: 'luni', yearly: 'ani' },
    status: 'Stare', statuses: { todo: 'De făcut', doing: 'În lucru', done: 'Terminată' },
    subtasks: 'Subsarcini', addSubtask: 'Adaugă o subsarcină…',
    overdue: 'Întârziată', today: 'Azi', tomorrow: 'Mâine', yesterday: 'Ieri',
    completedOn: 'Terminată {{date}}', reopen: 'Redeschide',
  },
  settings: {
    profile: 'Profil', language: 'Limbă', timeZone: 'Fus orar',
    password: 'Schimbă parola', currentPassword: 'Parola actuală', newPassword: 'Parola nouă',
    passwordChanged: 'Parola a fost schimbată. Celelalte dispozitive au fost deconectate.',
  },
  admin: {
    title: 'Utilizatori', intro: 'Conturile se creează aici: nu există înregistrare publică.',
    create: 'Creează utilizator', isAdmin: 'Administrator', you: 'tu', resetPassword: 'Setează parolă nouă',
    newPassword: 'Parola nouă', created: 'Creat {{date}}',
  },
  errors: {
    invalid: 'Valoarea nu este validă.', taken: 'Este deja folosit.', too_short: 'Prea scurtă: cel puțin 8 caractere.',
    too_long: 'Prea lung.', wrong_credentials: 'Utilizator sau parolă greșite.', wrong_password: 'Parolă greșită.',
    not_found: 'Nu a fost găsit.', too_deep: 'Subsarcinile nu pot avea subsarcini.', cannot_delete_self: 'Nu te poți șterge pe tine.',
    rate_limited: 'Prea multe încercări. Așteaptă un minut și încearcă din nou.', generic: 'Ceva n-a mers.',
  },
}

export default ro
