const en = {
  app: { name: 'ORDER', loading: 'Loading…', offline: "Can't reach the server. Is the tunnel or VPN up?", retry: 'Retry' },
  nav: { dashboard: 'Dashboard', tasks: 'Tasks', settings: 'Settings', admin: 'Users' },
  common: {
    save: 'Save', cancel: 'Cancel', delete: 'Delete', confirmDelete: 'Really delete?', add: 'Add', close: 'Close',
    edit: 'Edit', saved: 'Saved',
  },
  auth: {
    setupTitle: 'Welcome to ORDER',
    setupIntro: 'Create the first account. It becomes the admin, who creates the accounts for everyone else.',
    setupButton: 'Create admin account',
    loginTitle: 'Sign in',
    loginButton: 'Sign in',
    username: 'Username',
    usernameHint: '3–32 characters: lowercase letters, digits, . _ -',
    displayName: 'Name',
    password: 'Password',
    passwordHint: 'At least 8 characters',
    logout: 'Sign out',
  },
  dashboard: {
    morning: 'Good morning, {{name}}', afternoon: 'Good afternoon, {{name}}', evening: 'Good evening, {{name}}',
    today: 'Today', upcoming: 'Coming up', activity: 'Activity', allTasks: 'All tasks →',
    nothingToday: 'Nothing due today. Enjoy it.', nothingUpcoming: 'Nothing scheduled.',
  },
  heatmap: {
    total_one: '{{count}} action in this period', total_other: '{{count}} actions in this period',
    currentStreak: 'Current streak', longestStreak: 'Longest streak', days_one: '{{count}} day', days_other: '{{count}} days',
    cell_one: '{{count}} action on {{date}}', cell_other: '{{count}} actions on {{date}}',
    allModules: 'Everything', less: 'Less', more: 'More',
  },
  modules: { todo: 'Tasks', calendar: 'Calendar', finance: 'Finance', notes: 'Notes', journal: 'Journal' },
  tasks: {
    views: { today: 'Today', upcoming: 'Upcoming', inbox: 'Inbox', all: 'All open', done: 'Done' },
    lists: 'Lists', newList: 'New list', listName: 'List name', deleteList: 'Delete list',
    deleteListHint: 'Its tasks move to the Inbox.',
    quickAdd: 'Add a task… (#tag to tag it)',
    empty: 'No tasks here.',
    title: 'Title', notes: 'Notes', due: 'Due', noDate: 'No date', list: 'List', inbox: 'Inbox',
    priority: 'Priority', priorities: ['None', 'Low', 'Medium', 'High'],
    tags: 'Tags', tagsHint: 'Comma separated',
    repeat: 'Repeat', every: 'every',
    repeats: { none: 'Never', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Yearly' },
    units: { daily: 'days', weekly: 'weeks', monthly: 'months', yearly: 'years' },
    status: 'Status', statuses: { todo: 'To do', doing: 'Doing', done: 'Done' },
    subtasks: 'Subtasks', addSubtask: 'Add a subtask…',
    overdue: 'Overdue', today: 'Today', tomorrow: 'Tomorrow', yesterday: 'Yesterday',
    completedOn: 'Done {{date}}', reopen: 'Reopen',
  },
  settings: {
    profile: 'Profile', language: 'Language', timeZone: 'Time zone',
    password: 'Change password', currentPassword: 'Current password', newPassword: 'New password',
    passwordChanged: 'Password changed. Your other devices were signed out.',
  },
  admin: {
    title: 'Users', intro: 'Accounts are created here: there is no public sign-up.',
    create: 'Create user', isAdmin: 'Admin', you: 'you', resetPassword: 'Set new password',
    newPassword: 'New password', created: 'Created {{date}}',
  },
  errors: {
    invalid: 'This value is not valid.', taken: 'Already taken.', too_short: 'Too short: at least 8 characters.',
    too_long: 'Too long.', wrong_credentials: 'Wrong username or password.', wrong_password: 'Wrong password.',
    not_found: 'Not found.', too_deep: 'Subtasks cannot have subtasks.', cannot_delete_self: "You can't delete yourself.",
    rate_limited: 'Too many attempts. Wait a minute and try again.', generic: 'Something went wrong.',
  },
}

export default en
export type Messages = typeof en
