import type { UserRole } from '../types'

/** One help topic: an emoji, a heading, a few short paragraphs and an optional list of short lines. */
export interface HelpTopic {
  id: string
  emoji: string
  heading: string
  paragraphs: string[]
  bullets: string[]
}

export interface HelpGuide {
  /** The dialog's title. */
  title: string
  /** A line under the title. */
  subtitle: string
  topics: HelpTopic[]
}

const PARENT: HelpGuide = {
  title: 'Help for parents',
  subtitle: 'How Family Task Adventure works',
  topics: [
    {
      id: 'quick-start',
      emoji: '🚀',
      heading: 'Quick start',
      paragraphs: ['Four steps and your family is playing along.'],
      bullets: [
        'Open the 🏠 Family section and tap ➕ Add a kid for each child.',
        'Share the invite link from the Family section. Anyone who has it can join, so only send it to people you trust.',
        'In 🎯 Missions tap ➕ New task and create the first mission.',
        'In 🎁 Rewards add treats that kids can buy with their stars.',
      ],
    },
    {
      id: 'missions',
      emoji: '🎯',
      heading: 'Missions',
      paragraphs: [
        'A mission is a task for one or more kids. Pick a kind when you create it: 🎯 One-time, 🔁 Repeats (every day, week, month or year, from a start date) or 🔄 Taking turns.',
        'For Taking turns, tap the kids in the order they take turns. The first kid you tap starts. Tap ⏭️ Next kid on the mission to pass the turn.',
        'Switch on 🛡️ Needs a grown-up’s approval when a kid’s “I did it!” should wait for your OK.',
      ],
      bullets: [
        'How important? is Low, Medium or High. It suggests the reward size.',
        '⭐ Reward size is 1 to 10 stars, and you can change it yourself.',
        'Tap 📜 on a mission to see its history. Repeating missions also have a 📆 History of earlier times.',
        'Show missions as 🃏 Cards or as a 📋 List. The app remembers your choice.',
        'The counters at the top (All tasks, Done, Working, To do, Waiting for OK, Missed) count the kids’ tickets. Tap one to filter the list. You can also filter by kind and by kid.',
      ],
    },
    {
      id: 'approvals',
      emoji: '⏳',
      heading: 'Approvals',
      paragraphs: [
        'Missions that need a yes appear in ⏳ Waiting for your OK. Approve them to give the stars, or decline them.',
        'You can answer from the notification too, without opening the list.',
        'Missions that kids suggest appear in 💡 Ideas from your kids. Approve one and it becomes a mission, or decline it.',
      ],
      bullets: [],
    },
    {
      id: 'stars-rewards',
      emoji: '🎁',
      heading: 'Stars and rewards',
      paragraphs: [
        'Kids earn stars by finishing missions. They spend stars in the shop. The stars are spent the moment a kid asks for a reward.',
      ],
      bullets: [
        'Reward shop inventory lists everything in the shop. Edit it, pause it (kids stop seeing it) or delete it.',
        '➕ Add a new reward with a name, a cost in stars and an emoji.',
        '🙋 Kids’ reward requests: hand the reward over, then tap Fulfill.',
        '💡 Ideas from kids: a reward idea a kid sends. Approve it to add it to the shop.',
        'Star champions in the Family section show each kid’s stars to spend (earned minus spent) and their day streak.',
      ],
    },
    {
      id: 'allowance',
      emoji: '🪙',
      heading: 'Gold coins and allowance',
      paragraphs: [
        'Every star a kid earns is also one gold coin. Set a goal in 🪙 Allowance and the kid works towards it.',
        'When a kid reaches the goal the kid gets a celebration, and an entry for the allowance is added to their cash flow.',
      ],
      bullets: [
        '🎯 Set target: the coins to reach, the allowance sum, the currency, and whether it resets every week or every month.',
        '➕ Coin change: add a 🎁 Good change or a ⚠️ Bad change of 1 to 100 coins, with a reason.',
        'Made a mistake? Remove a coin change from the list for this period.',
      ],
    },
    {
      id: 'money',
      emoji: '💰',
      heading: 'Money',
      paragraphs: [
        'In 💰 Money pick a kid to see their balance: who owes whom.',
        '💸 Cash flow is the log of money between you and a kid. ➕ Add entry for “parents owe” or “kid owes parents”. Entries a kid adds wait as ⏳ until a parent taps ✅ Confirm or ✖️ Decline. The log is kept forever.',
        '📈 Investments help kids see money grow. Add a name, a sum, start and end dates and a yearly interest rate. The interest is simple: it is not added on top of itself. Only parents can add, edit or delete investments. Kids only look.',
      ],
      bullets: ['The currency is just a label. Changing it does not convert any amounts.'],
    },
    {
      id: 'notifications',
      emoji: '🔔',
      heading: 'Notifications',
      paragraphs: ['Tap a notification to jump to the right place. Use 📥 Inbox and 🗃️ Archived to switch lists.'],
      bullets: [
        '💬 Reply sends a message back, when replying is possible.',
        '🗃️ Archive tidies it away and you can restore it later. ✖️ Dismiss removes it.',
        '📣 Announce sends a message to all kids, all parents, or specific people you choose.',
      ],
    },
    {
      id: 'family',
      emoji: '🏠',
      heading: 'Family',
      paragraphs: ['The Family section shows everyone and the star champions.'],
      bullets: [
        'The invite link lets another grown-up or a kid join. The parent who created the family can 🔗 Change invite link: the old link then stops working.',
        '➕ Add a kid or ➕ Add a parent from here.',
        'Add a family photo. It shows in the top bar for the whole family.',
        'Tap Edit on a person to change their details (only the parent who created the family can edit or remove other parents). For a kid you can also 🔑 set a new password, for example when they forgot theirs.',
        'Remove deletes a person for good, with their missions and stars. The app asks you first.',
      ],
    },
    {
      id: 'week',
      emoji: '📅',
      heading: 'Week at a glance',
      paragraphs: [
        'Seven day columns show which missions fall on which day and for which kid. Tap a mission to open its card.',
        'Use ◀ Last week and Next week ▶ to move around, and 🖨️ Print for a paper copy of the week.',
      ],
      bullets: [],
    },
    {
      id: 'summary',
      emoji: '📊',
      heading: 'Summary',
      paragraphs: [
        'The 📊 button in the top bar opens the summary page: a look at how the family is doing in one place.',
        'You can export the summary from that page.',
      ],
      bullets: [],
    },
    {
      id: 'settings',
      emoji: '⚙️',
      heading: 'Settings',
      paragraphs: ['Open ⚙️ Settings in the top bar. Some settings are for this device only.'],
      bullets: [
        'Phone notifications: turn push notifications on or off for this device.',
        '✉️ Email by type: mission done, approval requests, reward requests, announcements and allowance goal reached. Each switch saves at once.',
        '🎉 Celebrations: confetti and badge pop-ups on or off.',
        '🔄 Check for updates: how often the page quietly checks for news, or never.',
        '🧩 Layout: choose which sections show, their order and whether each starts open. 📂 Open every section again undoes minimizing.',
        '🧨 Start from scratch deletes every task, reward, request, coin, notification and announcement for the family. People stay. Only the parent who created the family sees it. You must type the family name and your password to confirm, and it cannot be undone.',
      ],
    },
    {
      id: 'top-bar',
      emoji: '🧭',
      heading: 'Top bar shortcuts',
      paragraphs: [
        'The round buttons in the second row of the top bar jump to a section. Tap one and the section opens (if it was minimized), scrolls into view and flashes. The row follows your layout and slides sideways when there are many.',
        'The tiles at the top of the page work the same way: tap a counter and the Missions section opens, filtered.',
      ],
      bullets: [
        '📊 Summary, ℹ️ Help, ⚙️ Settings and 🔄 Refresh are always in the top bar.',
        'Under ⋯ More you find 👤 My account and 👋 Log out.',
      ],
    },
  ],
}

const KID: HelpGuide = {
  title: 'Help for explorers',
  subtitle: 'Everything you can do here',
  topics: [
    {
      id: 'missions',
      emoji: '📋',
      heading: 'Your missions',
      paragraphs: [
        'Your missions are in 📋 My missions. Do a mission, then tap ✅ I did it! You earn stars. 🎉',
        'Tap 🚀 I’m on it when you start. Some missions need a grown-up to say yes first. Then you see ⏳ Waiting for a grown-up.',
        'The buttons in the top card count your missions: due today, overdue, to do and more. Tap one to see just those.',
      ],
      bullets: ['Switch between 🃏 Cards and 📋 List to see your missions the way you like.'],
    },
    {
      id: 'turns',
      emoji: '🔄',
      heading: 'Taking turns',
      paragraphs: [
        'Some missions take turns between kids. If it says 🔁 Your turn!, go for it.',
        'If it says ⏳ Not your turn yet, wait. A grown-up passes the turn.',
      ],
      bullets: [],
    },
    {
      id: 'stars-shop',
      emoji: '⭐',
      heading: 'Stars and the reward shop',
      paragraphs: [
        'Every finished mission gives you stars. You can see them at the top.',
        'Spend stars in the 🛍️ Reward shop. Tap Redeem on a reward you want. If you do not have enough stars yet, the button stays grey and tells you how many more to save.',
        'When you ask, the stars are spent and a grown-up hands you the reward. Look in 🎁 My rewards to see what you asked for.',
      ],
      bullets: [],
    },
    {
      id: 'ideas',
      emoji: '💡',
      heading: 'Ideas you can send',
      paragraphs: ['Got a great idea? A grown-up will look at it.'],
      bullets: [
        '💡 Suggest a mission in the top card sends a mission idea.',
        'In 💡 Reward ideas you can suggest a treat for the shop.',
      ],
    },
    {
      id: 'gold-coins',
      emoji: '🪙',
      heading: 'Gold coins and your allowance',
      paragraphs: [
        'Every star you earn is also a gold coin. A grown-up sets a goal for a week or a month.',
        'Reach the goal and you unlock your allowance! 🎉',
      ],
      bullets: ['A grown-up can add or take away coins. You will see the reason in the list.'],
    },
    {
      id: 'money',
      emoji: '💰',
      heading: 'Your money page',
      paragraphs: [
        '💰 My money shows if you are owed money or if you owe some. Tap ➕ Add entry to say “parents owe me” or “I owe the parents”.',
        'A grown-up checks it before it counts. You can see if it is ⏳ waiting, ✅ confirmed or ❌ declined.',
        'In 📈 Investments you can watch how your money grows. A grown-up sets them up.',
      ],
      bullets: [],
    },
    {
      id: 'badges',
      emoji: '🏅',
      heading: 'Badges and celebrations',
      paragraphs: [
        'Badges are prizes for doing great things. Colourful badges are yours. Grey ones are still locked. 🔒',
        'When you earn one, you get a party with confetti! You can turn the parties off in ⚙️ Settings.',
      ],
      bullets: [],
    },
    {
      id: 'notifications',
      emoji: '🔔',
      heading: 'Notifications',
      paragraphs: ['Messages show up in 🔔 Notifications. Tap one to jump to the right place.'],
      bullets: [
        '💬 Reply lets you answer when it is allowed.',
        '🗃️ Archive puts a message away. ✖️ Dismiss clears it.',
      ],
    },
    {
      id: 'me',
      emoji: '👤',
      heading: 'Your look and photo',
      paragraphs: [
        'Tap ✏️ Edit my look at the top to change your name, your colour and your emoji.',
        'Want a photo? Tap ⋯ More, then 👤 My account, and add a picture of you.',
      ],
      bullets: [],
    },
    {
      id: 'top-bar',
      emoji: '🧭',
      heading: 'Shortcuts in the top bar',
      paragraphs: [
        'The little round buttons under your name jump to a part of the page. Slide them sideways to see them all.',
        'Tap one and that part opens up and shines for a moment. ✨',
      ],
      bullets: [
        '📊 Summary, ℹ️ Help, ⚙️ Settings and 🔄 Refresh are in the top bar too.',
        '⋯ More has 👤 My account and 👋 Log out.',
      ],
    },
  ],
}

const ADMIN: HelpGuide = {
  title: 'Help for admins',
  subtitle: 'The family control center',
  topics: [
    {
      id: 'admin',
      emoji: '🛡️',
      heading: 'What the admin page does',
      paragraphs: ['This is the control center for every family on the app.'],
      bullets: [
        '➕ Add a family member: create a parent, a kid or another admin. A kid needs a family.',
        '🔑 Reset a password for a person by their email. Their old sessions are signed out.',
        '👨‍👩‍👧‍👦 Everyone: see all accounts, ✏️ Edit them or 🗑️ Remove them.',
        '🏠 Families: see the families on the app.',
      ],
    },
    {
      id: 'top-bar',
      emoji: '🧭',
      heading: 'Top bar',
      paragraphs: [
        'The round buttons in the top bar jump to a section of this page. ⚙️ Settings holds the layout editor, and ⋯ More has 👤 My account and 👋 Log out.',
      ],
      bullets: [],
    },
  ],
}

const GUIDES: Record<UserRole, HelpGuide> = { parent: PARENT, child: KID, admin: ADMIN }

/** The help for a signed-in role. */
export function helpFor(role: UserRole): HelpGuide {
  return GUIDES[role]
}
