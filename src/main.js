
import './style.css'
import { supabase } from './supabase.js'

const app = document.querySelector('#app')

const accounts = {
  radiation: 'radiation@justus.local',
  respiration: 'respiration@justus.local'
}

let currentUser = null
let currentUsername = null
let realtimeChannel = null
let sessionVersion = 0
let activeUserId = null
let sessionInitialized = false
let replyingTo = null
let messageObserver = null
let typingTimeout = null
let remoteTypingTimeout = null

const availableEmojis = ['❤️', '😂', '🥹', '😮', '😢', '👍']
const MAX_PHOTO_SIZE = 20 * 1024 * 1024
const PHOTO_BUCKET = 'chat-photos'

function getOtherUserId() {
  return currentUsername === 'radiation'
    ? '33be894d-0df5-45a7-b426-9eca7e016326'
    : 'f1a97563-66dd-48db-97cb-83450762d4a0'
}

// STOP REALTIME

async function stopRealtime() {
  clearTimeout(typingTimeout)
  clearTimeout(remoteTypingTimeout)

  typingTimeout = null
  remoteTypingTimeout = null

  if (realtimeChannel) {
    const channel = realtimeChannel
    realtimeChannel = null
    await supabase.removeChannel(channel)
  }

  setOtherUserStatus(false)

  if (messageObserver) {
    messageObserver.disconnect()
    messageObserver = null
  }
}

// LOGIN SCREEN

function showLogin(error = '') {
  stopRealtime()

  app.innerHTML = `
    <main class="welcome">
      <div class="brand">just us<span>.</span></div>
      <div class="status">
        <span class="status-dot"></span>
        Private space
      </div>

      <h1>A little space<br>for just two.</h1>
      <p>Your conversations belong here.</p>

      <div class="login-card">
        <h2>Welcome back</h2>
        <p>Sign in to continue your conversation.</p>

        <form id="login-form">
          <input id="username" placeholder="Username" required autocomplete="username">
          <input id="password" type="password" placeholder="Password" required autocomplete="current-password">
          <button type="submit" id="login-button">Continue</button>
          <p id="login-error" style="color:#d44"></p>
        </form>

        <small>Private access · Two people only</small>
      </div>

      <footer>just us. · A private place to talk.</footer>
    </main>
  `

  document.querySelector('#login-error').textContent = error

  document.querySelector('#login-form').addEventListener('submit', async event => {
    event.preventDefault()

    const button = document.querySelector('#login-button')
    const errorBox = document.querySelector('#login-error')

    const username = document.querySelector('#username').value.trim().toLowerCase()
    const password = document.querySelector('#password').value

    if (!accounts[username]) {
      errorBox.textContent = 'Invalid username or password.'
      return
    }

    button.disabled = true
    button.textContent = 'Signing in...'

    const { error } = await supabase.auth.signInWithPassword({
      email: accounts[username],
      password
    })

    if (error) {
      button.disabled = false
      button.textContent = 'Continue'
      errorBox.textContent = 'Invalid username or password.'
    }
  })
}

// CHAT SCREEN

function showChat() {
  replyingTo = null

  const otherUsername = currentUsername === 'radiation'
    ? 'respiration'
    : 'radiation'

  app.innerHTML = `
    <main class="chat-page">
      <header class="chat-header">
        <div>
          <div class="brand">just us<span>.</span></div>
          <small>Private conversation</small>
        </div>
        <button id="logout-button" class="logout-button">Sign out</button>
      </header>

      <section class="chat-container">
        <div class="chat-intro">
          <span id="other-status-dot" class="status-dot" style="background:#999;"></span>
          <span id="other-status-text">${otherUsername} · Offline</span>
        </div>

        <div id="typing-indicator" class="typing-indicator" hidden>
          <span class="typing-dots">
            <i></i><i></i><i></i>
          </span>
          <span id="typing-text">Typing...</span>
        </div>

        <div id="messages" class="messages">
          <p class="empty-message">Your conversation starts here.</p>
        </div>

        <div id="reply-preview" class="reply-preview" hidden></div>

        <div id="photo-selection" hidden style="padding:8px 12px;font-size:13px;">
          <span id="photo-name"></span>
          <button type="button" id="remove-photo" style="margin-left:8px;">✕</button>
        </div>

        <form id="message-form" class="message-form">

          <div class="composer-input-wrap">
            <input
              id="message-input"
              type="text"
              placeholder="Write a message..."
              maxlength="2000"
              autocomplete="off"
            />

            <button
              type="button"
              id="emoji-button"
              aria-label="Open emoji picker"
              title="Choose emoji"
            >😊</button>

            <div id="emoji-picker" class="emoji-picker" hidden>
              <input
                type="text"
                id="emoji-search"
                placeholder="Search emojis..."
                autocomplete="off"
              />

              <div id="emoji-categories" class="emoji-categories"></div>
              <div id="emoji-grid" class="emoji-grid"></div>
            </div>
          </div>

          <input
            id="photo-input"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            hidden
          />

          <button type="button" id="photo-button" title="Attach a photo">＋ Photo</button>
          <button type="submit" id="send-button">Send</button>
        </form>

        <p class="chat-note">Messages disappear 5 minutes after first opening.</p>
      </section>
    </main>
  `

  document.querySelector('#logout-button').addEventListener('click', async () => {
    await supabase.auth.signOut()
  })

  document.querySelector('#message-form').addEventListener('submit', sendMessage)

  // EMOJI PICKER

  const emojiButton = document.querySelector('#emoji-button')
  const emojiPicker = document.querySelector('#emoji-picker')
  const messageInput = document.querySelector('#message-input')

  const emojis = [
    // SMILEYS & EMOTIONS
    '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','🙃','🫠','😉',
    '😊','😇','🥰','😍','🤩','😘','😗','☺️','😚','😙','🥲','😋',
    '😛','😜','🤪','😝','🤑','🤗','🤭','🫢','🫣','🤫','🤔','🫡',
    '🤐','🤨','😐','😑','😶','🫥','😏','😒','🙄','😬','😮‍💨','🤥',
    '😌','😔','😪','🤤','😴','😷','🤒','🤕','🤢','🤮','🥵','🥶',
    '🥴','😵','🤯','🥳','🥸','😎','🤓','🧐','😕','🫤','😟','🙁',
    '☹️','😮','😯','😲','😳','🥺','🥹','😦','😧','😨','😰','😥',
    '😢','😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡',
    '😠','🤬','😈','👿','💀','☠️','💩','🤡','👻','👽','👾','🤖',

    // HANDS & GESTURES
    '👋','🤚','🖐️','✋','🖖','🫱','🫲','🫳','🫴','👌','🤌','🤏',
    '✌️','🤞','🫰','🤟','🤘','🤙','👈','👉','👆','👇','☝️','🫵',
    '👍','👎','✊','👊','🤛','🤜','👏','🙌','🫶','👐','🤲','🤝',
    '🙏','✍️','💅','🤳','💪','🦾','🦿','🦵','🦶','👂','🦻','👃',
    '🧠','🫀','🫁','🦷','🦴','👀','👁️','👅','👄',

    // PEOPLE
    '👶','🧒','👦','👧','🧑','👨','👩','🧔','👱','🧓','👴','👵',
    '🙍','🙎','🙅','🙆','💁','🙋','🧏','🙇','🤦','🤷','👮','🕵️',
    '💂','🥷','👷','🫅','🤴','👸','👳','👲','🧕','🤵','👰','🤰',
    '🫃','🫄','👼','🎅','🤶','🧑‍🎄','🦸','🦹','🧙','🧚','🧛','🧜',
    '🧝','🧞','🧟','💆','💇','🚶','🧍','🧎','🏃','💃','🕺','🕴️',

    // HEARTS & SYMBOLS
    '❤️','🩷','🧡','💛','💚','💙','🩵','💜','🤎','🖤','🩶','🤍',
    '💔','❤️‍🔥','❤️‍🩹','❣️','💕','💞','💓','💗','💖','💘','💝',
    '💟','♥️','💌','💋','💯','💢','💥','💫','💦','💨','🕳️','💬',
    '👁️‍🗨️','🗨️','🗯️','💭','💤','✨','⭐','🌟','⚡','🔥','🌈','☀️',
    '🌤️','⛅','🌥️','🌦️','🌧️','⛈️','🌩️','🌨️','❄️','☃️','⛄','🌪️',
    '🌫️','🌊','💧','☔','☂️','🌙','🌛','🌜','🌚','🌝','🌞','🪐',

    // ANIMALS & NATURE
    '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐻‍❄️','🐨','🐯','🦁',
    '🐮','🐷','🐸','🐵','🙈','🙉','🙊','🐒','🐔','🐧','🐦','🐤',
    '🐣','🐥','🦆','🦅','🦉','🦇','🐺','🐗','🐴','🦄','🐝','🪱',
    '🐛','🦋','🐌','🐞','🐜','🪰','🪲','🪳','🦟','🦗','🕷️','🦂',
    '🐢','🐍','🦎','🦖','🦕','🐙','🦑','🦐','🦞','🦀','🐡','🐠',
    '🐟','🐬','🐳','🐋','🦈','🐊','🐅','🐆','🦓','🦍','🦧','🦣',
    '🐘','🦛','🦏','🐪','🐫','🦒','🦘','🐃','🐂','🐄','🐎','🐖',
    '🐏','🐑','🦙','🐐','🦌','🐕','🐩','🦮','🐈','🐈‍⬛','🪶','🐓',
    '🦃','🦚','🦜','🦢','🦩','🕊️','🐇','🦝','🦨','🦡','🦫','🦦',
    '🦥','🐁','🐀','🐿️','🦔','🌵','🎄','🌲','🌳','🌴','🪴','🌱',
    '🌿','☘️','🍀','🎍','🪷','🌸','🌼','🌻','🌹','🥀','🌺','🌷',

    // FOOD & DRINKS
    '🍇','🍈','🍉','🍊','🍋','🍌','🍍','🥭','🍎','🍏','🍐','🍑',
    '🍒','🍓','🫐','🥝','🍅','🫒','🥥','🥑','🍆','🥔','🥕','🌽',
    '🌶️','🫑','🥒','🥬','🥦','🧄','🧅','🍄','🥜','🫘','🌰','🍞',
    '🥐','🥖','🫓','🥨','🥯','🥞','🧇','🧀','🍖','🍗','🥩','🥓',
    '🍔','🍟','🍕','🌭','🥪','🌮','🌯','🫔','🥙','🧆','🥚','🍳',
    '🥘','🍲','🫕','🥣','🥗','🍿','🧈','🧂','🥫','🍱','🍘','🍙',
    '🍚','🍛','🍜','🍝','🍠','🍢','🍣','🍤','🍥','🥮','🍡','🥟',
    '🥠','🥡','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🥧','🍫',
    '🍬','🍭','🍮','🍯','🍼','🥛','☕','🫖','🍵','🧃','🥤','🧋',
    '🍶','🍺','🍻','🥂','🍷','🥃','🍸','🍹','🧉','🧊',

    // SPORTS & ACTIVITIES
    '⚽','🏀','🏈','⚾','🥎','🎾','🏐','🏉','🥏','🎱','🪀','🏓',
    '🏸','🏒','🏑','🥍','🏏','🪃','🥅','⛳','🪁','🏹','🎣','🤿',
    '🥊','🥋','🎽','🛹','🛼','🛷','⛸️','🥌','🎿','⛷️','🏂','🏋️',
    '🤼','🤸','⛹️','🤺','🤾','🏌️','🏇','🧘','🏄','🏊','🤽','🚣',
    '🧗','🚵','🚴','🏆','🥇','🥈','🥉','🏅','🎖️','🎗️','🎫','🎟️',
    '🎪','🤹','🎭','🩰','🎨','🎬','🎤','🎧','🎼','🎹','🥁','🎷',
    '🎺','🎸','🪕','🎻','🪈','🎮','🕹️','🎲','♟️','🧩','🧸','🪅',

    // TRAVEL & PLACES
    '🚗','🚕','🚙','🚌','🚎','🏎️','🚓','🚑','🚒','🚐','🛻','🚚',
    '🚛','🚜','🛵','🏍️','🛺','🚲','🛴','🛹','🛼','🚂','🚆','🚄',
    '🚅','🚈','🚇','🚊','🚉','✈️','🛫','🛬','🛩️','💺','🚁','🚀',
    '🛸','🚢','⛵','🛶','🚤','🛥️','🗺️','🧭','🏖️','🏝️','🏜️','🌋',
    '⛰️','🏔️','🗻','🏕️','⛺','🏠','🏡','🏢','🏬','🏥','🏦','🏨',
    '🏩','🏪','🏫','🏭','🏰','🏯','🗼','🗽','⛲','🎡','🎢','🎠',

    // OBJECTS & TECH
    '⌚','📱','📲','💻','⌨️','🖥️','🖨️','🖱️','🖲️','🕹️','💽','💾',
    '💿','📀','📷','📸','📹','🎥','📽️','🎞️','📞','☎️','📟','📠',
    '🔋','🪫','🔌','💡','🔦','🕯️','🪔','🧯','🛢️','💸','💵','💴',
    '💶','💷','🪙','💰','💳','💎','⚖️','🪜','🧰','🔧','🔨','⚒️',
    '🛠️','⛏️','🪓','🔩','⚙️','🧱','⛓️','🧲','🔫','💣','🧨','🪄',
    '🔪','🗡️','⚔️','🛡️','🚬','⚰️','🪦','⚱️','🏺','🔮','📿','🧿',
    '💈','⚗️','🔭','🔬','🕳️','🩻','🩺','💊','💉','🩹','🩼','🧬',
    '🦠','🧫','🧪','🌡️','🧹','🪠','🧺','🧻','🚽','🚿','🛁','🧼',
    '🪥','🪒','🧽','🪣','🧴','🛎️','🔑','🗝️','🚪','🪑','🛋️','🛏️',

    // CLOTHING
    '👓','🕶️','🥽','🥼','🦺','👔','👕','👖','🧣','🧤','🧥','🧦',
    '👗','👘','🥻','🩱','🩲','🩳','👙','👚','🪭','👛','👜','👝',
    '🎒','🩴','👞','👟','🥾','🥿','👠','👡','🩰','👢','👑','👒',
    '🎩','🎓','🧢','🪖','⛑️','📿','💄','💍','💎',

    // FLAGS & COMMON SYMBOLS
    '🏁','🚩','🎌','🏴','🏳️','🏳️‍🌈','🏳️‍⚧️','🇮🇳','🇺🇸','🇬🇧','🇯🇵','🇰🇷',
    '🇨🇦','🇦🇺','🇩🇪','🇫🇷','🇮🇹','🇧🇷','🇵🇰','🇳🇵','🇧🇩','🇱🇰',
    '❤️','✔️','☑️','✅','❌','❎','➕','➖','➗','✖️','♾️','‼️',
    '⁉️','❓','❔','❕','❗','〰️','➰','➿','🔴','🟠','🟡','🟢',
    '🔵','🟣','⚫','⚪','🟤','🔺','🔻','🔸','🔹','🔶','🔷','🔳',
    '🔲','▪️','▫️','◾','◽','⬛','⬜','🟥','🟧','🟨','🟩','🟦',
    '🟪','🟫','🔈','🔉','🔊','🔇','📢','📣','🔔','🔕','🎵','🎶'
  ]

  // EMOJI CATEGORIES

  const categoryStarts = [
    { name: 'Smileys', icon: '😀', start: '😀', end: '👋' },
    { name: 'People', icon: '👋', start: '👋', end: '❤️' },
    { name: 'Hearts', icon: '❤️', start: '❤️', end: '🐶' },
    { name: 'Nature', icon: '🐶', start: '🐶', end: '🍇' },
    { name: 'Food', icon: '🍕', start: '🍇', end: '⚽' },
    { name: 'Activities', icon: '⚽', start: '⚽', end: '🚗' },
    { name: 'Travel', icon: '🚗', start: '🚗', end: '⌚' },
    { name: 'Objects', icon: '💻', start: '⌚', end: '👓' },
    { name: 'Clothing', icon: '👕', start: '👓', end: '🏁' },
    { name: 'Flags & Symbols', icon: '🇮🇳', start: '🏁', end: null }
  ]

  const emojiGroups = categoryStarts.map(category => {
    const startIndex = emojis.indexOf(category.start)
    const endIndex = category.end
      ? emojis.indexOf(category.end)
      : emojis.length

    return {
      ...category,
      emojis: emojis.slice(startIndex, endIndex)
    }
  })

  const emojiGrid = document.querySelector('#emoji-grid')
  const emojiSearch = document.querySelector('#emoji-search')
  const emojiCategories = document.querySelector('#emoji-categories')

  let activeEmojiCategory = 'Smileys'

  // RECENT EMOJIS

  function getRecentEmojis() {
    try {
      return JSON.parse(localStorage.getItem('justus-recent-emojis') || '[]')
    } catch {
      return []
    }
  }

  function saveRecentEmoji(emoji) {
    const recent = getRecentEmojis().filter(item => item !== emoji)

    recent.unshift(emoji)

    localStorage.setItem(
      'justus-recent-emojis',
      JSON.stringify(recent.slice(0, 24))
    )
  }

  // EMOJI SEARCH KEYWORDS

  const emojiKeywords = {
    '😀': 'grin happy smile',
    '😂': 'laugh laughing tears funny',
    '🤣': 'rofl rolling laughing',
    '😊': 'smile happy',
    '😍': 'love heart eyes',
    '🥰': 'love affection',
    '😘': 'kiss',
    '😭': 'cry crying sad',
    '🥹': 'holding back tears',
    '😎': 'cool sunglasses',
    '🤔': 'think thinking',
    '😴': 'sleep tired',
    '😡': 'angry mad',
    '🥳': 'party celebration',
    '🤯': 'mind blown shock',
    '🥺': 'please cute',
    '👍': 'thumbs up good yes',
    '👎': 'thumbs down bad no',
    '👏': 'clap applause',
    '🙏': 'pray please thanks',
    '💪': 'strong muscle strength',
    '👀': 'eyes look',
    '❤️': 'red heart love',
    '🩷': 'pink heart love',
    '💔': 'broken heart heartbreak',
    '🔥': 'fire hot lit',
    '✨': 'sparkles magic',
    '⭐': 'star',
    '🎉': 'party celebration',
    '💯': 'hundred perfect',
    '🌙': 'moon night',
    '☀️': 'sun sunny',
    '🌈': 'rainbow',
    '🐶': 'dog puppy',
    '🐱': 'cat kitten',
    '🦁': 'lion',
    '🐼': 'panda',
    '🦄': 'unicorn',
    '🍕': 'pizza',
    '🍔': 'burger hamburger',
    '🍟': 'fries',
    '🍫': 'chocolate',
    '🍩': 'donut',
    '☕': 'coffee',
    '⚽': 'football soccer',
    '🏏': 'cricket',
    '🏆': 'trophy winner',
    '🎮': 'game gaming',
    '🎧': 'headphones music',
    '🚗': 'car vehicle',
    '✈️': 'airplane flight',
    '🚀': 'rocket space',
    '📱': 'phone mobile',
    '💻': 'laptop computer',
    '📸': 'camera photo',
    '🇮🇳': 'india flag'
  }

  // CATEGORY BUTTONS

  function renderEmojiCategories() {
    emojiCategories.innerHTML = `
      <button
        type="button"
        class="emoji-category ${
          activeEmojiCategory === 'Recent' ? 'active' : ''
        }"
        data-category="Recent"
        title="Recently used"
      >🕘</button>

      ${emojiGroups.map(category => `
        <button
          type="button"
          class="emoji-category ${
            activeEmojiCategory === category.name ? 'active' : ''
          }"
          data-category="${category.name}"
          title="${category.name}"
        >${category.icon}</button>
      `).join('')}
    `
  }

  // DISPLAY EMOJIS

  function renderEmojiGrid(list) {
    const uniqueEmojis = [...new Set(list)]

    emojiGrid.innerHTML = uniqueEmojis.length
      ? uniqueEmojis.map(emoji => `
          <button
            type="button"
            class="emoji-option"
            data-emoji="${emoji}"
          >${emoji}</button>
        `).join('')
      : '<p class="emoji-empty">No emojis found</p>'
  }

  function showEmojiCategory(categoryName) {
    activeEmojiCategory = categoryName

    emojiSearch.value = ''

    renderEmojiCategories()

    if (categoryName === 'Recent') {
      renderEmojiGrid(getRecentEmojis())
      return
    }

    const category = emojiGroups.find(
      item => item.name === categoryName
    )

    renderEmojiGrid(category?.emojis || [])
  }

  // SEARCH EMOJIS

  emojiSearch.addEventListener('input', () => {
    const query = emojiSearch.value.trim().toLowerCase()

    if (!query) {
      showEmojiCategory(activeEmojiCategory)
      return
    }

    const results = emojis.filter(emoji => {
      return emoji.includes(query) ||
        (emojiKeywords[emoji] || '').includes(query)
    })

    renderEmojiGrid(results)
  })

  // CATEGORY CLICK

  emojiCategories.addEventListener('click', event => {
    const button = event.target.closest('.emoji-category')

    if (!button) return

    showEmojiCategory(button.dataset.category)
  })

  // EMOJI SELECTION

  emojiGrid.addEventListener('click', event => {
    const button = event.target.closest('.emoji-option')

    if (!button) return

    const emoji = button.dataset.emoji

    const start = messageInput.selectionStart
    const end = messageInput.selectionEnd

    messageInput.value =
      messageInput.value.slice(0, start) +
      emoji +
      messageInput.value.slice(end)

    const newPosition = start + emoji.length

    messageInput.focus()
    messageInput.setSelectionRange(newPosition, newPosition)

    saveRecentEmoji(emoji)

    emojiPicker.hidden = true
  })

  // OPEN / CLOSE PICKER

  emojiButton.addEventListener('click', () => {
    emojiPicker.hidden = !emojiPicker.hidden

    if (!emojiPicker.hidden) {
      showEmojiCategory(
        getRecentEmojis().length ? 'Recent' : 'Smileys'
      )

      emojiSearch.focus()
    }
  })

  // CLOSE PICKER WHEN TYPING

  messageInput.addEventListener('input', () => {
    emojiPicker.hidden = true
  })

  // SEND TYPING STATUS

  messageInput.addEventListener('input', () => {
    if (messageInput.value.trim()) {
      sendTypingStatus(true)

      clearTimeout(typingTimeout)

      typingTimeout = setTimeout(() => {
        sendTypingStatus(false)
      }, 1500)
    } else {
      stopTyping()
    }
  })

  // REPLY PREVIEW

  document.querySelector('#reply-preview').addEventListener('click', event => {
    if (event.target.closest('#cancel-reply')) {
      cancelReply()
    }
  })

  // PHOTO UPLOAD

  const photoInput = document.querySelector('#photo-input')

  document.querySelector('#photo-button').addEventListener('click', () => {
    photoInput.click()
  })

  photoInput.addEventListener('change', () => {
    const file = photoInput.files[0]
    const selection = document.querySelector('#photo-selection')

    if (!file) {
      selection.hidden = true
      return
    }

    if (!file.type.startsWith('image/')) {
      alert('Please select an image.')
      photoInput.value = ''
      selection.hidden = true
      return
    }

    if (file.size > MAX_PHOTO_SIZE) {
      alert('Photo must be 20 MB or smaller.')
      photoInput.value = ''
      selection.hidden = true
      return
    }

    document.querySelector('#photo-name').textContent =
      `Selected: ${file.name}`

    selection.hidden = false
  })

  document.querySelector('#remove-photo').addEventListener('click', () => {
    photoInput.value = ''
    document.querySelector('#photo-selection').hidden = true
  })

  startRealtime()
}

// TYPING INDICATOR FUNCTIONS

function sendTypingStatus(isTyping) {
  if (!realtimeChannel || !currentUser) return

  realtimeChannel.send({
    type: 'broadcast',
    event: 'typing',
    payload: {
      username: currentUsername,
      isTyping
    }
  })
}

function stopTyping() {
  clearTimeout(typingTimeout)
  typingTimeout = null

  sendTypingStatus(false)
}

// ONLINE / OFFLINE STATUS

function setOtherUserStatus(isOnline) {
  const dot = document.querySelector('#other-status-dot')
  const text = document.querySelector('#other-status-text')

  if (!dot || !text) return

  const otherUsername = currentUsername === 'radiation'
    ? 'respiration'
    : 'radiation'

  dot.style.background = isOnline ? '#22c55e' : '#999'
  text.textContent = `${otherUsername} · ${isOnline ? 'Online' : 'Offline'}`
}

function updatePresenceStatus(channel) {
  if (!currentUser) return

  const state = channel.presenceState()
  const otherUserId = getOtherUserId()

  const otherUserIsOnline = Object.values(state).some(presences =>
    presences.some(presence => presence.user_id === otherUserId)
  )

  setOtherUserStatus(otherUserIsOnline)
}

// REALTIME

function startRealtime() {
  if (realtimeChannel) return

  const channel = supabase.channel('just-us-messages', {
    config: {
      presence: {
        key: currentUser.id
      }
    }
  })

  realtimeChannel = channel

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'messages'
      },
      () => {
        loadMessages()
      }
    )
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'message_reactions'
      },
      () => {
        loadMessages()
      }
    )
    .on('broadcast', { event: 'typing' }, ({ payload }) => {
      if (!payload || payload.username === currentUsername) return

      const indicator = document.querySelector('#typing-indicator')
      const typingText = document.querySelector('#typing-text')

      if (!indicator || !typingText) return

      clearTimeout(remoteTypingTimeout)

      if (payload.isTyping) {
        typingText.textContent = `${payload.username} is typing...`
        indicator.hidden = false

        remoteTypingTimeout = setTimeout(() => {
          indicator.hidden = true
        }, 2500)
      } else {
        indicator.hidden = true
      }
    })
    .on('presence', { event: 'sync' }, () => {
      updatePresenceStatus(channel)
    })
    .subscribe(async status => {
      console.log('Realtime status:', status)

      if (status === 'SUBSCRIBED') {
        const { error } = await channel.track({
          user_id: currentUser.id,
          username: currentUsername,
          online_at: new Date().toISOString()
        })

        if (error) {
          console.error('Could not publish online status:', error)
        }

        updatePresenceStatus(channel)
      }
    })

  loadMessages()
}

// REPLY

function setReply(message) {
  replyingTo = {
    id: message.id,
    content: message.content,
    sender_id: message.sender_id
  }

  const preview = document.querySelector('#reply-preview')

  preview.hidden = false
  preview.innerHTML = `
    <div class="reply-preview-content">
      <strong>
        Replying to ${message.sender_id === currentUser.id ? 'yourself' : 'them'}
      </strong>
      <span>${escapeHTML(message.content)}</span>
    </div>
    <button type="button" id="cancel-reply" aria-label="Cancel reply">✕</button>
  `

  document.querySelector('#message-input').focus()
}

function cancelReply() {
  replyingTo = null

  const preview = document.querySelector('#reply-preview')

  if (preview) {
    preview.hidden = true
    preview.innerHTML = ''
  }
}

// SEND MESSAGE

async function sendMessage(event) {
  event.preventDefault()

  const input = document.querySelector('#message-input')
  const button = document.querySelector('#send-button')
  const photoInput = document.querySelector('#photo-input')

  const file = photoInput.files[0]
  const content = input.value.trim()

  if (!content && !file) return
  if (!currentUser) return

  if (file && file.size > MAX_PHOTO_SIZE) {
    alert('Photo must be 20 MB or smaller.')
    return
  }

  button.disabled = true
  button.textContent = file ? 'Uploading...' : 'Sending...'

  let imagePath = null

  try {
    if (file) {
      const extensions = {
        'image/jpeg': 'jpg',
        'image/png': 'png',
        'image/webp': 'webp',
        'image/gif': 'gif'
      }

      const extension = extensions[file.type]

      if (!extension) {
        throw new Error('Only JPEG, PNG, WebP and GIF images are supported.')
      }

      imagePath = `${currentUser.id}/${crypto.randomUUID()}.${extension}`

      const { error: uploadError } = await supabase
        .storage
        .from(PHOTO_BUCKET)
        .upload(imagePath, file, {
          contentType: file.type,
          upsert: false
        })

      if (uploadError) throw uploadError
    }

    const { error } = await supabase
      .from('messages')
      .insert({
        sender_id: currentUser.id,
        receiver_id: getOtherUserId(),
        content: content || '📷 Photo',
        image_path: imagePath,
        reply_to_id: replyingTo?.id || null
      })

    if (error) {
      if (imagePath) {
        await supabase.storage
          .from(PHOTO_BUCKET)
          .remove([imagePath])
      }

      throw error
    }

    input.value = ''
    stopTyping()

    photoInput.value = ''
    document.querySelector('#photo-selection').hidden = true

    cancelReply()
    input.focus()

    await loadMessages()

  } catch (error) {
    console.error('Message sending failed:', error)
    alert('Message could not be sent: ' + error.message)
  } finally {
    button.disabled = false
    button.textContent = 'Send'
  }
}

// MESSAGE TIME

function formatMessageTime(timestamp) {
  return new Date(timestamp).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit'
  })
}

// REACTIONS

async function toggleReaction(messageId, emoji, reactions) {
  const existing = reactions.find(
    reaction =>
      reaction.message_id === messageId &&
      reaction.user_id === currentUser.id &&
      reaction.emoji === emoji
  )

  let result

  if (existing) {
    result = await supabase
      .from('message_reactions')
      .delete()
      .eq('id', existing.id)
  } else {
    result = await supabase
      .from('message_reactions')
      .insert({
        message_id: messageId,
        user_id: currentUser.id,
        emoji
      })
  }

  if (result.error) {
    console.error('Reaction failed:', result.error)
    alert('Could not update reaction: ' + result.error.message)
    return
  }

  await loadMessages()
}

// LOAD MESSAGES

async function loadMessages() {
  if (!currentUser) return

  const userId = currentUser.id

  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .order('created_at', { ascending: true })

  if (error) {
    console.error('Could not load messages:', error)
    return
  }

  if (currentUser?.id !== userId) return

  const { data: reactions, error: reactionError } = await supabase
    .from('message_reactions')
    .select('*')

  if (reactionError) {
    console.error('Could not load reactions:', reactionError)
    return
  }

  if (currentUser?.id !== userId) return

  const container = document.querySelector('#messages')
  if (!container) return

  // CREATE TEMPORARY PRIVATE PHOTO URLS

  const photoUrls = {}

  const photoMessages = data.filter(message => message.image_path)

  await Promise.all(
    photoMessages.map(async message => {
      const { data: signedData, error: signedError } = await supabase
        .storage
        .from(PHOTO_BUCKET)
        .createSignedUrl(message.image_path, 600)

      if (signedError) {
        console.error('Could not load photo:', signedError)
        return
      }

      photoUrls[message.id] = signedData.signedUrl
    })
  )

  if (currentUser?.id !== userId) return

  const wasNearBottom =
    container.scrollHeight - container.scrollTop - container.clientHeight < 120

  const previousScrollHeight = container.scrollHeight
  const previousScrollTop = container.scrollTop

  if (!data.length) {
    container.innerHTML =
      '<p class="empty-message">Your conversation starts here.</p>'
    return
  }

  container.innerHTML = data.map(message => {
    const mine = message.sender_id === currentUser.id

    const originalMessage = message.reply_to_id
      ? data.find(item => item.id === message.reply_to_id)
      : null

    const messageReactions = reactions.filter(
      reaction => reaction.message_id === message.id
    )

    const reactionHTML = availableEmojis.map(emoji => {
      const matching = messageReactions.filter(
        reaction => reaction.emoji === emoji
      )

      const selected = matching.some(
        reaction => reaction.user_id === currentUser.id
      )

      return `
        <button
          type="button"
          class="reaction-button ${selected ? 'selected' : ''}"
          data-message-id="${message.id}"
          data-emoji="${emoji}"
          title="${selected ? 'Remove reaction' : 'React'}"
        >
          ${emoji}
          ${matching.length ? `<span>${matching.length}</span>` : ''}
        </button>
      `
    }).join('')

    const photoHTML = photoUrls[message.id]
      ? `
        <img
          src="${escapeHTML(photoUrls[message.id])}"
          alt="Shared photo"
          loading="lazy"
          style="display:block;max-width:100%;max-height:350px;width:auto;height:auto;border-radius:12px;margin:8px 0;object-fit:contain;"
        />
      `
      : ''

    return `
      <div
        class="message-row ${mine ? 'mine' : 'theirs'}"
        data-message-id="${message.id}"
      >
        <div class="message-bubble">

          ${
            originalMessage
              ? `
                <div class="quoted-message">
                  <strong>
                    ${originalMessage.sender_id === currentUser.id ? 'You' : 'Them'}
                  </strong>
                  <p>${escapeHTML(originalMessage.content)}</p>
                </div>
              `
              : ''
          }

          ${photoHTML}

          ${
            message.content !== '📷 Photo'
              ? `<p>${escapeHTML(message.content)}</p>`
              : ''
          }

          <small>
            ${mine ? 'You' : 'Them'}
            · ${formatMessageTime(message.created_at)}

            ${
              message.edited_at
                ? '<span class="edited-label"> · Edited</span>'
                : ''
            }

            ${
              mine
                ? `<span class="message-status">
                    ${message.viewed_at ? ' · Seen' : ' · Sent'}
                  </span>`
                : ''
            }

            ${
              message.viewed_at && message.expires_at
                ? `<span class="message-timer" data-expiry="${new Date(message.expires_at).getTime()}"></span>`
                : ''
            }
          </small>

          <div class="message-actions">

            ${
              mine && message.content !== '📷 Photo'
                ? `
                  <button
                    type="button"
                    class="edit-message-button"
                    data-edit-id="${message.id}"
                  >Edit</button>
                `
                : ''
            }

            ${
              message.content !== '📷 Photo'
                ? `
                  <button
                    type="button"
                    class="copy-message-button"
                    data-copy-id="${message.id}"
                  >Copy</button>
                `
                : ''
            }

            <button
              type="button"
              class="reply-button"
              data-reply-id="${message.id}"
            >
              Reply
            </button>

            <button
              type="button"
              class="delete-message-button"
              data-delete-id="${message.id}"
              title="Delete this message for both people"
            >
              Delete
            </button>

            <div class="reaction-list">
              ${reactionHTML}
            </div>
          </div>

        </div>
      </div>
    `
  }).join('')

  container.onclick = async event => {

    // EDIT MESSAGE

    const editButton = event.target.closest('.edit-message-button')

    if (editButton) {
      const messageId = editButton.dataset.editId
      const message = data.find(item => item.id === messageId)

      if (!message || message.sender_id !== currentUser.id) return

      const newContent = prompt('Edit your message:', message.content)

      if (newContent === null) return

      const trimmedContent = newContent.trim()

      if (!trimmedContent) {
        alert('Message cannot be empty.')
        return
      }

      if (trimmedContent.length > 2000) {
        alert('Message must be 2000 characters or less.')
        return
      }

      if (trimmedContent === message.content) return

      editButton.disabled = true
      editButton.textContent = 'Saving...'

      const { error: editError } = await supabase
        .from('messages')
        .update({
          content: trimmedContent,
          edited_at: new Date().toISOString()
        })
        .eq('id', messageId)
        .eq('sender_id', currentUser.id)

      if (editError) {
        console.error('Message edit failed:', editError)
        alert('Could not edit message: ' + editError.message)

        editButton.disabled = false
        editButton.textContent = 'Edit'
        return
      }

      await loadMessages()
      return
    }

    // COPY MESSAGE

    const copyButton = event.target.closest('.copy-message-button')

    if (copyButton) {
      const messageId = copyButton.dataset.copyId
      const message = data.find(item => item.id === messageId)

      if (!message) return

      try {
        await navigator.clipboard.writeText(message.content)

        copyButton.textContent = 'Copied!'
        copyButton.disabled = true

        setTimeout(() => {
          if (copyButton.isConnected) {
            copyButton.textContent = 'Copy'
            copyButton.disabled = false
          }
        }, 1200)

      } catch (error) {
        console.error('Copy failed:', error)
        alert('Could not copy message. Please try again.')
      }

      return
    }

    // REACTIONS

    const reactionButton = event.target.closest('.reaction-button')

    if (reactionButton) {
      const messageId = reactionButton.dataset.messageId
      const emoji = reactionButton.dataset.emoji

      reactionButton.disabled = true

      await toggleReaction(messageId, emoji, reactions)
      return
    }

    // DELETE MESSAGE FOR BOTH PEOPLE

    const deleteButton = event.target.closest('.delete-message-button')

    if (deleteButton) {
      const messageId = deleteButton.dataset.deleteId

      const confirmed = confirm(
        'Delete this message for both people? This cannot be undone.'
      )

      if (!confirmed) return

      deleteButton.disabled = true
      deleteButton.textContent = 'Deleting...'

      const { error: deleteError } = await supabase
        .from('messages')
        .delete()
        .eq('id', messageId)

      if (deleteError) {
        console.error('Message deletion failed:', deleteError)
        alert('Could not delete message: ' + deleteError.message)

        deleteButton.disabled = false
        deleteButton.textContent = 'Delete'
        return
      }

      await loadMessages()
      return
    }

    // REPLY

    const replyButton = event.target.closest('.reply-button')

    if (replyButton) {
      const message = data.find(
        item => item.id === replyButton.dataset.replyId
      )

      if (message) setReply(message)
    }
  }

  if (wasNearBottom) {
    container.scrollTop = container.scrollHeight
  } else {
    container.scrollTop =
      previousScrollTop + (container.scrollHeight - previousScrollHeight)
  }

  // FIVE-MINUTE MESSAGE TIMER

  if (messageObserver) {
    messageObserver.disconnect()
  }

  messageObserver = new IntersectionObserver(async entries => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue

      const messageId = entry.target.dataset.messageId
      const message = data.find(item => item.id === messageId)

      if (
        message &&
        message.receiver_id === currentUser.id &&
        message.viewed_at === null
      ) {
        messageObserver.unobserve(entry.target)

        const { error: openError } = await supabase.rpc(
          'open_message',
          { p_message_id: messageId }
        )

        if (openError) {
          console.error('Could not start message timer:', openError)
        }
      }
    }
  }, {
    root: container,
    threshold: 0.5
  })

  data.forEach(message => {
    if (
      message.receiver_id === currentUser.id &&
      message.viewed_at === null
    ) {
      const element = container.querySelector(
        `[data-message-id="${message.id}"]`
      )

      if (element) messageObserver.observe(element)
    }
  })

  updateMessageTimers()
}

// HTML SAFETY

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, character => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#039;'
  })[character])
}

// LOGIN / LOGOUT SESSION

async function handleSession(session) {
  const nextUserId = session?.user?.id || null

  if (sessionInitialized && nextUserId === activeUserId) {
    return
  }

  sessionInitialized = true
  activeUserId = nextUserId

  const version = ++sessionVersion

  if (!session) {
    currentUser = null
    currentUsername = null

    await stopRealtime()

    if (version !== sessionVersion) return

    showLogin()
    return
  }

  currentUser = session.user

  currentUsername = Object.keys(accounts).find(
    username => accounts[username] === currentUser.email
  )

  if (!currentUsername) {
    await supabase.auth.signOut()
    return
  }

  await stopRealtime()

  if (version !== sessionVersion) return

  showChat()
}

supabase.auth.onAuthStateChange((event, session) => {
  Promise.resolve().then(() => handleSession(session))
})

// MESSAGE COUNTDOWN DISPLAY

function updateMessageTimers() {
  document.querySelectorAll('.message-timer').forEach(timer => {
    const expiry = Number(timer.dataset.expiry)
    const remaining = Math.max(0, Math.ceil((expiry - Date.now()) / 1000))

    if (remaining <= 0) {
      timer.textContent = ' · Expiring...'
      return
    }

    const minutes = Math.floor(remaining / 60)
    const seconds = remaining % 60

    timer.textContent =
      ` · ${minutes}:${String(seconds).padStart(2, '0')}`
  })
}

setInterval(updateMessageTimers, 1000)
