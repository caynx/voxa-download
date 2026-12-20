export type EmojiItem = { e: string; k: string };
export type EmojiCategory = { id: string; label: string; icon: string; emojis: EmojiItem[] };

function cat(id: string, label: string, icon: string, raw: string): EmojiCategory {
  const emojis: EmojiItem[] = raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const space = line.indexOf(' ');
      if (space < 0) return { e: line, k: '' };
      return { e: line.slice(0, space), k: line.slice(space + 1) };
    });
  return { id, label, icon, emojis };
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  cat(
    'yuzler',
    'Yüzler',
    '😀',
    `😀 gulen yuz smile happy grin
😃 gulen yuz smile happy
😄 gulumseme smile happy
😁 siritsma grin
😆 kahkaha laugh
😅 terli gulumseme sweat smile
😂 gozyasi kahkaha joy laugh
🤣 yerde gulmek rofl
😊 mahcup gulumseme blush smile
😇 masum melek angel
🙂 hafif gulumseme slight smile
😉 goz kirpma wink
😍 ask gozleri heart eyes love
🥰 ask dolu smiling hearts love
😘 opucuk kiss
😋 lezzetli yummy
😜 dil cikarma wink tongue
🤪 cilgin crazy
🤨 kac kaldirmis skeptical
🧐 monokl monocle
🤓 inek gozluk nerd
😎 havali gunes gozlugu cool
🥳 parti party
😏 sinsi smirking
😒 memnun degil unamused
😞 uzgun disappointed
😔 dusunceli pensive
😟 endiseli worried
😕 kafasi karismis confused
🙁 hafif uzgun frown
😣 zorlaniyor persevere
😖 sikilmis confounded
😫 yorgun tired
😩 bitkin weary
🥺 yalvaran pleading
😢 aglayan cry sad
😭 hickirarak aglama sob
😤 burnundan soluma triumph
😠 kizgin angry
😡 ofkeli rage
🤯 patlayan kafa mind blown
😳 kizarmis flushed
🥵 sicak hot
🥶 donmus cold
😱 korkmus scream
😨 korku fear
😰 endiseli ter anxious
😥 hayal kirikligi sad relieved
🤗 sarilma hug
🤭 agzini kapatti giggle
🫢 saskin el agizda gasp
🫣 gozetleyen peek
🤫 sessiz shush
🤔 dusunen thinking
🫡 selam asker salute
😶 sessiz no mouth
😐 notr neutral
😑 ifadesiz expressionless
😬 buzulmus grimace
🙄 goz devirme roll eyes
😴 uyuyan sleeping
🤤 salya akan drool
😪 uykulu sleepy
😵 basi donen dizzy
🥴 sarsefa drunk
🤢 midesi bulanan nauseated
🤮 kusan vomiting
🤧 hapsiran sneeze
😷 maskeli mask
🤒 hasta sick
🤕 yarali hurt
🤠 kovboy cowboy
🥸 kiyafet degistirmis disguised
😺 kedi smile
😸 kedi gulumseme
😹 kedi kahkaha
😻 kedi ask
😼 kedi siritma
🙈 gormeyen maymun see no evil
🙉 duymayan maymun hear no evil
🙊 konusmayan maymun speak no evil`,
  ),
  cat(
    'el',
    'El Hareketleri',
    '👋',
    `👋 el sallama wave hello
🤚 kalkmis avuc raised back
🖐️ acik el hand
✋ dur hand stop
🖖 vulcan selam
👌 tamam ok
🤌 tuzlama pinched fingers
🤏 azcik pinch
✌️ zafer victory peace
🤞 sans dilegi crossed fingers
🫰 parmak kalbi finger heart
🤟 seni seviyorum love you
🤘 rock isareti
🤙 ara beni call me
👈 sola isaret left
👉 saga isaret right
👆 yukari isaret up
👇 asagi isaret down
☝️ isaret parmagi index up
👍 begeni thumbs up like
👎 begenmeme thumbs down dislike
✊ yumruk fist
👊 yumruk vurusu bump
🤛 sola yumruk
🤜 saga yumruk
👏 alkis clap
🙌 iki el kaldirma raise hands
🫶 kalp elleri heart hands
👐 acik eller open hands
🤲 dua avuclari palms up
🤝 tokalasma handshake
🙏 tesekkur pray thanks
✍️ yaziyor writing
💪 pazı bilek strong
🦾 mekanik kol
👀 gozler eyes
👁️ tek goz eye
👄 dudak lips
🧠 beyin brain
🫂 sarilma kucaklasma`,
  ),
  cat(
    'kalpler',
    'Kalpler & Semboller',
    '❤️',
    `❤️ kirmizi kalp love heart
🧡 turuncu kalp orange
💛 sari kalp yellow
💚 yesil kalp green
💙 mavi kalp blue
💜 mor kalp purple
🖤 siyah kalp black
🤍 beyaz kalp white
🤎 kahverengi kalp brown
💔 kirik kalp broken
❣️ kalp unlem heart exclamation
💕 iki kalp two hearts
💞 donen kalpler revolving
💓 carpan kalp beating
💗 buyuyen kalp growing
💖 isiltili kalp sparkling
💘 oklu kalp cupid
💝 kurdeleli kalp gift heart
✨ isilti sparkles
⭐ yildiz star
🌟 parlayan yildiz glowing
💫 basi donen yildiz dizzy
🔥 ates fire
💯 yuz puan hundred
✅ onay check
❌ hayir cross
⚡ simsek zap
💥 carpisma boom
💤 uyku zzz
🎵 nota music
🎶 notalar notes
➕ arti plus
➖ eksi minus
➗ bolu divide
✖️ carpma multiply
♾️ sonsuz infinity
❓ soru isareti question
❗ unlem exclamation
‼️ cift unlem
⁉️ soru unlem
💬 konusma balonu speech
💭 dusunce balonu thought
🗯️ ofke balonu
💡 fikir ampul idea
🔔 zil bell
🔕 susturulmus zil
🎉 parti party
🎊 konfeti confetti
🎁 hediye gift
🏆 kupa trophy
🥇 altin madalya
👑 tac crown
💎 elmas diamond
🚀 roket rocket
🛸 ufo
👾 uzayli canavar`
  ),
  cat(
    'doga',
    'Doğa',
    '🐾',
    `🐶 kopek dog
🐱 kedi cat
🐭 fare mouse
🐹 hamster
🐰 tavsan rabbit
🦊 tilki fox
🐻 ayi bear
🐼 panda
🐨 koala
🐯 kaplan tiger
🦁 aslan lion
🐮 inek cow
🐷 domuz pig
🐸 kurbaga frog
🐵 maymun monkey
🐔 tavuk chicken
🐧 penguen penguin
🐦 kus bird
🦆 ordek duck
🦉 baykus owl
🦄 tek boynuzlu at unicorn
🐝 ari bee
🐛 tiril bug
🦋 kelebek butterfly
🐌 salyangoz snail
🐞 ugur bocegi ladybug
🐢 kaplumbaga turtle
🐍 yilan snake
🐙 ahtapot octopus
🦑 kalamar squid
🦀 yengec crab
🐬 yunus dolphin
🐳 balina whale
🦈 kopekbaligi shark
🐊 timsah crocodile
🐘 fil elephant
🦒 zurafa giraffe
🦓 zebra
🐆 pars leopard
🐎 at horse
🐐 keci goat
🐑 koyun sheep
🦙 lama
🐕 kopek
🐈 kedi
🌵 kaktus cactus
🌲 cam agaci evergreen
🌳 agac tree
🌴 palmiye palm
🌱 fide seedling
🌿 otlar herbs
☘️ yonca shamrock
🍀 dort yaprakli yonca luck
🍂 sonbahar yapragi fallen leaf
🍁 akcaagac yapragi maple
🌷 lale tulip
🌹 gul rose
🌺 hatmi hibiscus
🌻 aycicegi sunflower
🌼 papatya blossom
🌸 kiraz cicegi cherry blossom
💐 buket bouquet
🌈 gokkusagi rainbow
☀️ gunes sun
🌤️ parcali bulutlu
⛅ bulutlu gunes
🌧️ yagmur rain
⛈️ firtina storm
❄️ kar tanesi snowflake
☃️ kardan adam snowman
🌙 hilal ay moon
🌛 ay yuzlu
🌌 samanyolu galaxy
🌍 dunya globe
🌎 amerika kitasi
🌏 asya kitasi`
  ),
  cat(
    'yiyecek',
    'Yiyecek & İçecek',
    '🍕',
    `🍏 yesil elma
🍎 kirmizi elma
🍐 armut pear
🍊 mandalina orange
🍋 limon lemon
🍌 muz banana
🍉 karpuz watermelon
🍇 uzum grapes
🍓 cilek strawberry
🫐 yaban mersini blueberry
🍒 kiraz cherry
🍑 seftali peach
🥭 mango
🍍 ananas pineapple
🥥 hindistan cevizi coconut
🥝 kivi kiwi
🍅 domates tomato
🥑 avokado avocado
🥦 brokoli
🥕 havuc carrot
🌽 misir corn
🌶️ aci biber
🥒 salatalik cucumber
🥬 marul
🧄 sarimsak garlic
🧅 sogan onion
🥔 patates potato
🥐 kruvasan croissant
🥖 baget ekmek
🥨 simit pretzel
🧇 waffle
🥞 pankek pancake
🍳 sahanda yumurta
🥓 pastirma bacon
🍗 tavuk but
🍔 hamburger
🍟 patates kizartmasi fries
🍕 pizza
🌭 sosisli hotdog
🥪 sandvic sandwich
🌮 taco
🌯 durum burrito
🥙 durum doner
🍜 eriste ramen
🍝 spagetti pasta
🍣 suşi sushi
🍱 bento
🍛 kori
🍚 pilav
🍙 pirinc topu
🍢 sis kebap
🍡 dango
🍧 buz
🍨 dondurma
🍦 kucuk dondurma
🥧 turta pie
🧁 kek cupcake
🍰 pasta dilimi cake
🎂 dogum gunu pastasi
🍫 cikolata chocolate
🍬 seker candy
🍭 lolipop
🍩 donut
🍪 kurabiye cookie
🍿 patlamis misir popcorn
☕ kahve coffee
🍵 cay tea
🧋 bubble tea
🥤 gazli icecek
🧃 meyve suyu
🍺 bira beer
🍻 bira toast
🥂 kadeh toast
🍷 sarap wine
🥃 viski
🍸 kokteyl
🍯 bal honey`
  ),
  cat(
    'aktivite',
    'Aktivite & Spor',
    '🎮',
    `⚽ futbol topu
🏀 basketbol
🏈 amerikan futbolu
⚾ beyzbol
🎾 tenis
🏐 voleybol
🏉 ragbi
🎱 bilardo
🏓 masa tenisi
🏸 badminton
🥅 kale
🏒 buz hokeyi
🏏 kriket
🎮 oyun kolu game
🕹️ joystick
🎲 zar dice
🧩 puzzle
🎯 hedef dart
🎳 bovling
🎨 palet sanat
🎬 klaket film
🎤 mikrofon
🎧 kulaklik
🎼 muzik notasi
🎹 piyano
🥁 davul
🎸 gitar
🎻 keman
🏆 kupa
🥇 altin
🥈 gumus
🥉 bronz
🏅 madalya
🚀 roket
✈️ ucak
🚗 araba
🚕 taksi
🚌 otobus
🚲 bisiklet
🏍️ motosiklet
🚂 tren
🚁 helikopter
⛵ yelkenli
🚤 hizli tekne
🏝️ ada
🏖️ plaj
🏔️ dag
⛺ cadir
🏠 ev
🏢 bina
🏰 kale
🎡 donme dolap
🎢 hiz treni
🎠 atli karinca
🎪 sirk
🔥 kamp atesi`
  ),
  cat(
    'nesneler',
    'Nesneler & Teknoloji',
    '💻',
    `🖥️ masaustu bilgisayar
💻 dizustu laptop
⌨️ klavye keyboard
🖱️ fare mouse
📱 telefon
☎️ telefon
📞 telefon ahizesi
📷 fotograf makinesi
📹 video kamera
🎥 sinema kamerasi
📺 televizyon
📻 radyo
⏰ alarm saati
⏱️ kronometre
📝 not
📖 kitap
📚 kitaplar
✏️ kalem
🖊️ tuy kalem
🖌️ firca
📌 raptiye
📎 ataç
🔗 baglanti link
📊 grafik
📈 artan grafik
📉 azalan grafik
📅 takvim
🗑️ cop kutusu
🔨 cekic
🛠️ aletler
⚙️ disli ayar
🧰 takim cantasi
🧲 miknatis
🧪 deney tupu
🔬 mikroskop
🔭 teleskop
🛰️ uydu
💊 hap ilac
🩹 yara bandi
🩺 stetoskop
🚪 kapi
🪑 sandalye
🛋️ koltuk
🛏️ yatak
🚿 dus
🛁 kuvet
🧼 sabun
🧸 oyuncak ayi
🪄 sihirli degnek
🔮 kristal kure
💰 para cantasi
🪙 madeni para
💳 kredi karti
🔑 anahtar
🔒 kilitli
🔓 kilit acik
📦 koli
📮 posta kutusu
🧭 pusula
🔦 el feneri
🔋 pil
🔌 fis
✉️ zarf
📩 gelen kutusu`
  ),
  cat(
    'yerler',
    'Yerler & Seyahat',
    '🌍',
    `🗺️ harita
🧭 pusula
🏔️ dag zirvesi
⛰️ dag
🌋 yanardag
🏕️ kamp
🏖️ plaj
🏜️ col
🏝️ tropik ada
🏟️ stadyum
🏛️ muze
🏗️ insaat
🏘️ mahalle
🏚️ terkedilmis ev
🏥 hastane
🏦 banka
🏨 otel
🏫 okul
⛽ benzin istasyonu
🚦 trafik isigi
🗿 heykel
🎡 donme dolap
🎢 hiz treni
🎠 atli karinca
⛲ fiskiye
🌉 kopru
🌃 gece sehri
🌆 alacakaranli sehir
🌇 gun batimi
🌌 yildizli gokyuzu`
  ),
  cat(
    'bayraklar',
    'Bayraklar',
    '🇹🇷',
    `🇹🇷 turkiye turkish flag
🇩🇪 almanya germany
🇺🇸 abd usa
🇬🇧 birlesik krallik uk
🇫🇷 fransa france
🇮🇹 italya italy
🇪🇸 ispanya spain
🇳🇱 hollanda netherlands
🇸🇪 isvec sweden
🇯🇵 japonya japan
🇰🇷 guney kore korea
🇧🇷 brezilya brazil
🇨🇦 kanada canada
🇦🇺 avustralya australia
🇺🇦 ukrayna ukraine
🇵🇱 polonya poland
🇬🇷 yunanistan greece
🇷🇺 rusya russia
🇨🇳 cin china
🇮🇳 hindistan india`
  ),
];

export const EMOJI_INDEX = new Map<string, EmojiItem>();
for (const category of EMOJI_CATEGORIES) {
  for (const item of category.emojis) {
    if (!EMOJI_INDEX.has(item.e)) EMOJI_INDEX.set(item.e, item);
  }
}

export function searchEmojis(query: string): EmojiItem[] {
  const q = query.trim().toLocaleLowerCase('tr-TR');
  if (!q) return [];
  const results: EmojiItem[] = [];
  for (const category of EMOJI_CATEGORIES) {
    for (const item of category.emojis) {
      if (item.k.toLocaleLowerCase('tr-TR').includes(q) || category.label.toLocaleLowerCase('tr-TR').includes(q)) {
        results.push(item);
        if (results.length >= 60) return results;
      }
    }
  }
  return results;
}

export const QUICK_REACTIONS = ['👍', '❤️', '😂', '🔥', '🎉', '😮', '😢', '🙏'];
