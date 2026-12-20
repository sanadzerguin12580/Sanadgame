import React, { useMemo, useState } from 'react';
import { FlatList, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { translate } from '../i18n';
import { spacing, useTheme } from '../theme';
import { Chip } from './ui';

/* ------------------------------------------------------------------ */
/* Built-in emoji data                                                  */
/* ------------------------------------------------------------------ */

export interface EmojiCategory {
  key: 'smileys' | 'people' | 'animals' | 'food' | 'activities' | 'travel' | 'objects' | 'symbols' | 'flags';
  labelKey: 'emojiSmileys' | 'emojiPeople' | 'emojiAnimals' | 'emojiFood' | 'emojiActivities' | 'emojiTravel' | 'emojiObjects' | 'emojiSymbols' | 'emojiFlags';
  icon: string;
  emojis: string[];
}

function splitEmojis(text: string): string[] {
  return text
    .split(' ')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    key: 'smileys',
    labelKey: 'emojiSmileys',
    icon: '😀',
    emojis: splitEmojis('😀 😃 😄 😁 😆 😅 😂 🤣 😊 😇 🙂 🙃 😉 😌 😍 🥰 😘 😗 😙 😚 😋 😛 😝 😜 🤪 🤨 🧐 🤓 😎 🤩 🥳 😏 😒 😞 😔 😟 😕 🙁 😣 😖 😫 😩 🥺 😢 😭 😤 😠 😡 🤯 😳 🥵 🥶 😱 😨 😰 😥 🤗 🤔 🤭 🤫 🤥 😶 😐 😑 😬 🙄 😯 😴 🤤 😪 😵 🤐 🥴 🤢 🤮 🤧 😷 🤒 🤕'),
  },
  {
    key: 'people',
    labelKey: 'emojiPeople',
    icon: '👍',
    emojis: splitEmojis('👋 🤚 🖐 ✋ 🖖 👌 🤌 🤏 ✌ 🤞 🤟 🤘 🤙 👈 👉 👆 👇 ☝ 👍 👎 ✊ 👊 🤛 🤜 👏 🙌 👐 🤲 🤝 🙏 ✍ 💅 💪 🦾 🦵 🦶 👂 👃 🧠 👀 👁 👄 👶 🧒 👦 👧 🧑 👨 👩 🧓 👴 👵 🙈 🙉 🙊 💃 🕺 👯 🧘 👫 👭 👬 💑 💏'),
  },
  {
    key: 'animals',
    labelKey: 'emojiAnimals',
    icon: '🐶',
    emojis: splitEmojis('🐶 🐱 🐭 🐹 🐰 🦊 🐻 🐼 🐨 🐯 🦁 🐮 🐷 🐸 🐵 🙈 🐔 🐧 🐦 🐤 🦆 🦅 🦉 🦇 🐺 🐗 🐴 🦄 🐝 🐛 🦋 🐌 🐞 🐢 🐍 🐙 🦑 🦀 🐠 🐟 🐬 🐳 🦈 🐊 🐘 🦒 🦓 🐄 🐑 🐐 🐕 🐈 🐇 🐿 🦔 🌵 🎄 🌲 🌳 🌴 🌱 🌿 ☘ 🍀 🍁 🍂 🍃 🌷 🌹 🌺 🌸 🌼 🌻 🌞 🌝 🌙 ⭐ 🌟 ✨ ⚡ 🔥 🌈 ☁ ⛅ 🌧 ⛈ ❄ ☃'),
  },
  {
    key: 'food',
    labelKey: 'emojiFood',
    icon: '🍕',
    emojis: splitEmojis('🍏 🍎 🍐 🍊 🍋 🍌 🍉 🍇 🍓 🫐 🍈 🍒 🍑 🥭 🍍 🥥 🥝 🍅 🍆 🥑 🥦 🥬 🥒 🌶 🌽 🥕 🥔 🍠 🥐 🥯 🍞 🥖 🥨 🧀 🥚 🍳 🥞 🧇 🥓 🍔 🍟 🍕 🌭 🥪 🌮 🌯 🥙 🧆 🍜 🍝 🍣 🍱 🍛 🍚 🍙 🍘 🍢 🍡 🍧 🍨 🍦 🥧 🧁 🍰 🎂 🍮 🍭 🍬 🍫 🍿 🍩 🍪 ☕ 🍵 🧃 🥤 🍺 🍻 🥂 🍷 🥃 🍸 🍹'),
  },
  {
    key: 'activities',
    labelKey: 'emojiActivities',
    icon: '⚽',
    emojis: splitEmojis('⚽ 🏀 🏈 ⚾ 🥎 🎾 🏐 🏉 🎱 🏓 🏸 🥅 🏒 🏑 🥍 🏏 ⛳ 🏹 🎣 🥊 🥋 🎽 ⛸ 🥌 🎿 ⛷ 🏂 🏋 🤼 🤸 ⛹ 🤺 🤾 🏌 🏇 🧘 🏄 🏊 🤽 🚣 🧗 🚴 🚵 🎪 🎭 🎨 🎬 🎤 🎧 🎼 🎹 🥁 🎷 🎺 🎸 🎻 🎲 ♟ 🎯 🎳 🎮 🎰 🧩'),
  },
  {
    key: 'travel',
    labelKey: 'emojiTravel',
    icon: '✈️',
    emojis: splitEmojis('🚗 🚕 🚙 🚌 🚎 🏎 🚓 🚑 🚒 🚐 🚚 🚛 🚜 🛴 🚲 🛵 🏍 🛺 🚨 🚔 🚍 🚘 🚖 🚠 🚡 🚟 🚃 🚋 🚞 🚝 🚄 🚅 🚈 🚂 🚆 🚇 🚊 🚉 ✈ 🛫 🛬 🛩 💺 🚀 🛸 🚁 🛶 ⛵ 🚤 🛥 🛳 ⛴ 🚢 ⚓ ⛽ 🚧 🚦 🗺 🗿 🗽 🗼 🏰 🏯 🏟 🎡 🎢 🎠 ⛲ ⛱ 🏖 🏝 🏜 🌋 ⛰ 🏔 🗻 🏕 🏠 🏡 🏘 🏚 🏗 🏭 🏢 🏬 🏣 🏤 🏥 🏦 🏨 🏪 🏫 🏩 💒 🏛 ⛪ 🕌 🕍 🕋'),
  },
  {
    key: 'objects',
    labelKey: 'emojiObjects',
    icon: '💡',
    emojis: splitEmojis('⌚ 📱 💻 ⌨ 🖥 🖨 🖱 🖲 💽 💾 💿 📀 📼 📷 📸 📹 🎥 📽 🎞 📞 ☎ 📟 📠 📺 📻 🎙 🎚 🎛 🧭 ⏱ ⏲ ⏰ 🕰 ⌛ ⏳ 📡 🔋 🔌 💡 🔦 🕯 🧯 🛢 💸 💵 💰 💳 💎 ⚖ 🔧 🔨 ⚒ 🛠 ⛏ 🔩 ⚙ ⛓ 🧰 🧲 🔫 💣 🧨 🪓 🔪 🗡 ⚔ 🛡 🚬 ⚰ ⚱ 🏺 🔮 📿 🧿 💈 ⚗ 🔭 🔬 🔍 🕳 💊 💉 🩸 🧬 🦠 🧫 🧪 🌡 🧹 🧺 🧻 🚽 🚰 🚿 🛁 🛀 🧼 🪒 🧽 🧴 🛎 🔑 🗝 🚪 🪑 🛋 🛏 🛌 🧸 🖼 🛍 🛒 🎁 🎈 🎏 🎀 🎊 🎉 🎎 🏮 🎐 🧧 ✉ 📩 📨 📧 💌 📥 📤 📦 🏷 📪 📫 📬 📭 📮 📯 📜 📃 📄 📑 📊 📈 📉 🗒 🗓 📆 📅 📇 🗃 🗳 🗄 📋 📁 📂 🗂 🗞 📰 📓 📔 📒 📕 📗 📘 📙 📚 📖 🔖 🧷 🔗 📎 🖇 📐 📏 📌 📍 ✂ 🖊 🖋 ✒ 🖌 🖍 📝 ✏ 🔏 🔐 🔒 🔓'),
  },
  {
    key: 'symbols',
    labelKey: 'emojiSymbols',
    icon: '❤️',
    emojis: splitEmojis('❤ 🧡 💛 💚 💙 💜 🖤 🤍 🤎 💔 ❣ 💕 💞 💓 💗 💖 💘 💝 💟 ☮ ✝ ☪ 🕉 ☸ ✡ 🔯 🕎 ☯ ☦ ⛎ ♈ ♉ ♊ ♋ ♌ ♍ ♎ ♏ ♐ ♑ ♒ ♓ 🆔 ⚛ ☢ ☣ 📴 📳 📵 🔕 🔇 🔈 🔉 🔊 🔔 🔕 💯 💢 💥 💫 💦 💨 🕳 💬 🗨 🗯 💭 💤 ✅ ❌ ❎ ✔ ☑ 🔘 🔴 🟠 🟡 🟢 🔵 🟣 ⚫ ⚪ ⬛ ⬜ ◼ ◻ ▪ ▫ 🔶 🔷 🔸 🔹 🔺 🔻 ⭕ 🚫 ⛔ ❗ ❕ ❓ ❔ ‼ ⁉ 💲 💱 © ® ™ ➕ ➖ ➗ ✖ ➰ ➿ 〽 ⚠ 🔃 🔄 🔙 🔚 🔛 🔜 🔝 🔀 🔁 🔂 ▶ ⏩ ◀ ⏪ 🔼 ⏫ 🔽 ⏬ ⏸ ⏹ ⏺ ⏭ ⏮ ⏯ 🔅 🔆 📶 📵 🆗 🆕 🆙 🆒 🆓 🆖 🅰 🅱 🅾 🆎 🅿 🈁'),
  },
  {
    key: 'flags',
    labelKey: 'emojiFlags',
    icon: '🏳️',
    emojis: splitEmojis('🏁 🚩 🎌 🏴 🏳 🏳️‍🌈 🇩🇿 🇲🇦 🇹🇳 🇱🇾 🇪🇬 🇸🇦 🇦🇪 🇶🇦 🇰🇼 🇧🇭 🇴🇲 🇯🇴 🇱🇧 🇸🇾 🇮🇶 🇵🇸 🇾🇪 🇸🇩 🇫🇷 🇧🇪 🇨🇭 🇨🇦 🇺🇸 🇬🇧 🇩🇪 🇪🇸 🇮🇹 🇵🇹 🇳🇱 🇹🇷 🇷🇺 🇨🇳 🇯🇵 🇰🇷 🇮🇳 🇵🇰 🇮🇩 🇲🇾 🇸🇳 🇨🇮 🇲🇱 🇨🇲 🇳🇬 🇬🇭 🇰🇪 🇿🇦 🇧🇷 🇦🇷 🇲🇽 🇦🇺'),
  },
];

export const ALL_EMOJIS: string[] = EMOJI_CATEGORIES.flatMap((category) => category.emojis);
export const QUICK_REACTIONS = ['❤️', '😂', '😮', '😢', '👍', '🙏'];

/* ------------------------------------------------------------------ */
/* Recently used emoji (in-memory, per app session)                     */
/* ------------------------------------------------------------------ */

let recentEmojis: string[] = [];

export function rememberEmoji(emoji: string): void {
  recentEmojis = [emoji, ...recentEmojis.filter((item) => item !== emoji)].slice(0, 24);
}

export function getRecentEmojis(): string[] {
  return recentEmojis;
}

function searchEmojis(query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const names = EMOJI_SEARCH_NAMES;
  const matches: string[] = [];
  for (let index = 0; index < ALL_EMOJIS.length; index += 1) {
    const name = names[index];
    if (name && name.includes(q)) matches.push(ALL_EMOJIS[index] as string);
  }
  return matches.slice(0, 60);
}

/** English keyword names for a subset of emoji, used by the picker search box. */
const EMOJI_SEARCH_NAMES: string[] = (() => {
  const table: Record<string, string> = {
    '😀': 'grin smile happy', '😃': 'smile happy', '😄': 'smile happy joy', '😁': 'grin happy', '😆': 'laugh happy', '😅': 'sweat smile', '😂': 'laugh tears joy funny',
    '🤣': 'laugh rofl funny', '😊': 'blush smile', '😇': 'angel innocent', '🙂': 'slight smile', '🙃': 'upside down', '😉': 'wink', '😌': 'relieved calm', '😍': 'love heart eyes',
    '🥰': 'love hearts', '😘': 'kiss love', '😗': 'kiss', '😋': 'yum tasty', '😛': 'tongue', '😜': 'wink tongue', '🤪': 'crazy', '🤨': 'suspicious', '🧐': 'monocle', '🤓': 'nerd',
    '😎': 'cool sunglasses', '🤩': 'star struck', '🥳': 'party celebrate', '😏': 'smirk', '😒': 'unamused', '😞': 'sad disappointed', '😔': 'sad pensive', '😟': 'worried',
    '😕': 'confused', '🙁': 'sad frown', '😣': 'persevere', '😖': 'confounded', '😫': 'tired', '😩': 'weary', '🥺': 'pleading', '😢': 'cry sad tear', '😭': 'cry sob sad',
    '😤': 'angry triumph', '😠': 'angry', '😡': 'angry rage', '🤯': 'mind blown', '😳': 'flushed', '🥵': 'hot', '🥶': 'cold', '😱': 'scream fear', '😨': 'fear', '😰': 'anxious',
    '😥': 'sad relieved', '🤗': 'hug', '🤔': 'think', '🤭': 'oops', '🤫': 'shush quiet', '😶': 'silent', '😐': 'neutral', '😑': 'expressionless', '😬': 'grimace', '🙄': 'eye roll',
    '😯': 'surprised', '😴': 'sleep', '🤤': 'drool', '😪': 'sleepy', '😵': 'dizzy', '🤐': 'zip', '🥴': 'woozy', '🤢': 'nausea', '🤮': 'vomit', '🤧': 'sneeze', '😷': 'mask sick',
    '🤒': 'sick', '🤕': 'hurt', '👋': 'wave hello hi', '🖐': 'hand', '✋': 'hand stop', '🖖': 'vulcan', '👌': 'ok', '✌': 'peace victory', '🤞': 'fingers crossed', '🤟': 'love you',
    '🤘': 'rock', '🤙': 'call me', '👍': 'thumbs up like yes', '👎': 'thumbs down dislike no', '👏': 'clap applause', '🙌': 'raise hands', '🤝': 'handshake deal', '🙏': 'pray thanks please',
    '💪': 'strong muscle', '👀': 'eyes look', '🧠': 'brain', '💃': 'dance', '🕺': 'dance', '🙈': 'monkey see', '🙉': 'monkey hear', '🙊': 'monkey speak', '🐶': 'dog puppy', '🐱': 'cat',
    '🐭': 'mouse', '🐹': 'hamster', '🐰': 'rabbit bunny', '🦊': 'fox', '🐻': 'bear', '🐼': 'panda', '🐨': 'koala', '🐯': 'tiger', '🦁': 'lion', '🐮': 'cow', '🐷': 'pig',
    '🐸': 'frog', '🐵': 'monkey', '🐔': 'chicken', '🐧': 'penguin', '🐦': 'bird', '🦆': 'duck', '🦅': 'eagle', '🦉': 'owl', '🐺': 'wolf', '🐴': 'horse', '🦄': 'unicorn',
    '🐝': 'bee', '🦋': 'butterfly', '🐢': 'turtle', '🐍': 'snake', '🐙': 'octopus', '🦀': 'crab', '🐠': 'fish', '🐬': 'dolphin', '🐳': 'whale', '🦈': 'shark', '🐘': 'elephant',
    '🌹': 'rose flower', '🌻': 'sunflower', '🌞': 'sun', '🌙': 'moon', '⭐': 'star', '🌟': 'star sparkle', '✨': 'sparkles', '⚡': 'lightning', '🔥': 'fire hot', '🌈': 'rainbow',
    '❄': 'snow', '☃': 'snowman', '🍎': 'apple', '🍌': 'banana', '🍉': 'watermelon', '🍓': 'strawberry', '🍇': 'grapes', '🍒': 'cherry', '🍋': 'lemon', '🥑': 'avocado',
    '🍕': 'pizza', '🍔': 'burger', '🍟': 'fries', '🌭': 'hot dog', '🥪': 'sandwich', '🌮': 'taco', '🍜': 'noodles', '🍝': 'pasta', '🍣': 'sushi', '🍚': 'rice', '🍰': 'cake',
    '🎂': 'birthday cake', '🍫': 'chocolate', '🍿': 'popcorn', '🍩': 'donut', '🍪': 'cookie', '☕': 'coffee tea', '🍵': 'tea', '🥤': 'drink', '🍺': 'beer', '🍷': 'wine',
    '⚽': 'football soccer', '🏀': 'basketball', '🎾': 'tennis', '🎮': 'game video game', '🎧': 'headphones music', '🎤': 'microphone', '🎸': 'guitar', '🎬': 'movie clapper',
    '🎉': 'party celebrate', '🎁': 'gift present', '🏆': 'trophy', '🚗': 'car', '🚕': 'taxi', '🚌': 'bus', '🚑': 'ambulance', '🚚': 'truck', '🚲': 'bicycle bike',
    '✈': 'airplane plane travel', '🚀': 'rocket', '🚁': 'helicopter', '🚢': 'ship', '🏠': 'house home', '🏢': 'office building', '🏥': 'hospital', '🏦': 'bank', '🏫': 'school',
    '⛪': 'church', '🕌': 'mosque', '🕋': 'kaaba', '⌚': 'watch', '📱': 'phone mobile', '💻': 'laptop computer', '📷': 'camera', '📺': 'tv television', '⏰': 'alarm clock',
    '💡': 'idea bulb', '💰': 'money', '💳': 'card', '💎': 'diamond', '🔧': 'wrench tool', '🔑': 'key', '🔒': 'lock', '🔓': 'unlock', '❤': 'heart love red', '🧡': 'heart orange',
    '💛': 'heart yellow', '💚': 'heart green', '💙': 'heart blue', '💜': 'heart purple', '🖤': 'heart black', '🤍': 'heart white', '💔': 'broken heart', '💕': 'hearts love two',
    '💯': '100 hundred', '💥': 'boom', '💬': 'chat message', '✅': 'check done', '❌': 'cross no', '⚠': 'warning', '🚫': 'forbidden no', '❗': 'exclamation', '❓': 'question',
    '🔔': 'bell notification', '🔕': 'bell mute', '🎯': 'target', '🧩': 'puzzle', '🎨': 'art palette', '🧸': 'teddy bear', '👑': 'crown king', '💍': 'ring', '🌍': 'earth world',
    '🇩🇿': 'algeria flag', '🇲🇦': 'morocco flag', '🇹🇳': 'tunisia flag', '🇪🇬': 'egypt flag', '🇸🇦': 'saudi arabia flag', '🇦🇪': 'uae flag', '🇫🇷': 'france flag', '🇧🇪': 'belgium flag',
    '🇨🇦': 'canada flag', '🇺🇸': 'usa flag', '🇬🇧': 'uk flag', '🇩🇪': 'germany flag', '🇪🇸': 'spain flag', '🇮🇹': 'italy flag', '🇹🇷': 'turkey flag', '🇷🇺': 'russia flag',
    '🇨🇳': 'china flag', '🇯🇵': 'japan flag', '🇰🇷': 'korea flag', '🇮🇳': 'india flag', '🇵🇰': 'pakistan flag', '🇮🇩': 'indonesia flag', '🇧🇷': 'brazil flag', '🇦🇺': 'australia flag',
  };
  return ALL_EMOJIS.map((emoji) => table[emoji] ?? '');
})();

/* ------------------------------------------------------------------ */
/* Picker component                                                     */
/* ------------------------------------------------------------------ */

export function EmojiPicker({ onSelect, onClose }: { onSelect: (emoji: string) => void; onClose?: () => void }) {
  const theme = useTheme();
  const { colors } = theme;
  const [categoryKey, setCategoryKey] = useState<string>('smileys');
  const [query, setQuery] = useState('');

  const list = useMemo(() => {
    if (query.trim().length > 0) return searchEmojis(query);
    if (categoryKey === 'recent') return getRecentEmojis();
    const category = EMOJI_CATEGORIES.find((item) => item.key === categoryKey);
    return category ? category.emojis : [];
  }, [categoryKey, query]);

  const columns = 8;

  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: spacing.md, paddingTop: spacing.xs }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          placeholder={`${translate('search')} 🔍`}
          placeholderTextColor={colors.textMuted}
          style={{ backgroundColor: colors.inputBg, color: colors.text, borderRadius: 12, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, fontSize: 15, borderWidth: 1, borderColor: colors.border, textAlign: theme.textAlign }}
        />
      </View>
      {query.trim().length === 0 ? (
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: spacing.md, paddingVertical: spacing.sm, flexDirection: theme.row }}>
          {getRecentEmojis().length > 0 ? <Chip label={translate('emojiRecent')} selected={categoryKey === 'recent'} onPress={() => setCategoryKey('recent')} /> : null}
          {EMOJI_CATEGORIES.map((category) => (
            <Chip key={category.key} label={category.icon} selected={categoryKey === category.key} onPress={() => setCategoryKey(category.key)} />
          ))}
        </ScrollView>
      ) : null}
      <FlatList
        data={list}
        key={`emoji-${columns}`}
        numColumns={columns}
        keyboardShouldPersistTaps="handled"
        initialNumToRender={40}
        keyExtractor={(item, index) => `${item}-${index}`}
        ListEmptyComponent={
          <Text style={{ color: colors.textMuted, textAlign: 'center', padding: spacing.xl }}>
            {categoryKey === 'recent' ? translate('noRecent') : translate('noResults')}
          </Text>
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => {
              rememberEmoji(item);
              onSelect(item);
            }}
            style={({ pressed }) => ({ flex: 1 / columns, aspectRatio: 1, alignItems: 'center', justifyContent: 'center', opacity: pressed ? 0.5 : 1 })}
          >
            <Text style={{ fontSize: 30 }}>{item}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}
