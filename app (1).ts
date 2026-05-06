import sqlite3
import random
from datetime import datetime, timedelta
from telegram import Update, InlineKeyboardButton, InlineKeyboardMarkup
from telegram.ext import Application, CommandHandler, CallbackQueryHandler, ContextTypes

BOT_TOKEN ="8712552651:AAHc45rfhCW_f8ipoxvMKLfxAX9GOfBVWCI"

START_Z_COINS = 50000
BONUS_Z_COINS = 100000

conn = sqlite3.connect('zov_casino.db', check_same_thread=False)
c = conn.cursor()
c.execute('''CREATE TABLE IF NOT EXISTS users
             (user_id INTEGER PRIMARY KEY,
              username TEXT,
              first_name TEXT,
              last_name TEXT,
              player_number INTEGER,
              z_balance INTEGER,
              usd_balance REAL,
              total_bet_count INTEGER,
              total_turnover REAL,
              register_date TEXT,
              last_bonus TEXT,
              language TEXT DEFAULT 'ru',
              current_bet_z REAL DEFAULT 10,
              current_bet_usd REAL DEFAULT 1)''')
conn.commit()

def get_user(user_id):
    c.execute("SELECT * FROM users WHERE user_id=?", (user_id,))
    return c.fetchone()

def create_user(user_id, username, first_name, last_name):
    player_number = random.randint(10000, 99999)
    now = datetime.now().isoformat()
    c.execute("INSERT INTO users VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
              (user_id, username, first_name, last_name, player_number,
               START_Z_COINS, 0.0, 0, 0.0, now, now, 'ru', 10.0, 1.0))
    conn.commit()

def update_z_balance(user_id, amount):
    c.execute("UPDATE users SET z_balance = z_balance + ? WHERE user_id=?", (amount, user_id))
    conn.commit()

def update_stats(user_id, bet_amount):
    c.execute("UPDATE users SET total_bet_count = total_bet_count + 1, total_turnover = total_turnover + ? WHERE user_id=?", (bet_amount, user_id))
    conn.commit()

def can_bonus(user_id):
    c.execute("SELECT last_bonus FROM users WHERE user_id=?", (user_id,))
    row = c.fetchone()
    if not row:
        return True
    last = datetime.fromisoformat(row[0])
    return datetime.now() - last >= timedelta(hours=24)

def give_bonus(user_id):
    if can_bonus(user_id):
        update_z_balance(user_id, BONUS_Z_COINS)
        c.execute("UPDATE users SET last_bonus=? WHERE user_id=?", (datetime.now().isoformat(), user_id))
        conn.commit()
        return True
    return False

# ========== ИГРЫ ==========
def roll_dice(num):
    return [random.randint(1, 6) for _ in range(num)]

async def play_cube(update, context, bet, bet_type, exact_num=None):
    user_id = update.effective_user.id
    user = get_user(user_id)
    if user[5] < bet:
        await update.message.reply_text("❌ Недостаточно Z монет!")
        return
    dice = roll_dice(1)[0]
    win = False
    coef = 2
    if bet_type == "less":
        win = dice in [1,2,3]
    elif bet_type == "more":
        win = dice in [4,5,6]
    elif bet_type == "even":
        win = dice % 2 == 0
    elif bet_type == "odd":
        win = dice % 2 == 1
    elif bet_type == "exact":
        win = dice == exact_num
        coef = 5
    win_amount = bet * coef if win else 0
    if win:
        update_z_balance(user_id, win_amount)
        await update.message.reply_text(f"🎲 Выпало: {dice}\n✅ Выигрыш! +{win_amount} 🪙 Z")
    else:
        update_z_balance(user_id, -bet)
        await update.message.reply_text(f"🎲 Выпало: {dice}\n❌ Проигрыш! -{bet} 🪙 Z")
    update_stats(user_id, bet)

async def play_sum7(update, bet):
    user_id = update.effective_user.id
    d1, d2 = roll_dice(2)
    s = d1 + d2
    if s < 7:
        win_amount = bet * 2.4
        text = f"🎲 {d1}+{d2}={s} <7\n✅ +{win_amount} Z"
    elif s == 7:
        win_amount = bet * 5
        text = f"🎲 {d1}+{d2}={s} =7\n✅ +{win_amount} Z"
    else:
        win_amount = -bet
        text = f"🎲 {d1}+{d2}={s} >7\n❌ -{bet} Z"
    if win_amount > 0:
        update_z_balance(user_id, win_amount)
    else:
        update_z_balance(user_id, win_amount)
    await update.message.reply_text(text)
    update_stats(user_id, bet)

async def play_product(update, bet):
    user_id = update.effective_user.id
    d1, d2 = roll_dice(2)
    p = d1 * d2
    if 1 <= p <= 18:
        win_amount = bet * 1.25
        text = f"🎲 {d1}×{d2}={p} (1-18)\n✅ +{win_amount} Z"
    else:
        win_amount = bet * 4.4
        text = f"🎲 {d1}×{d2}={p} (19-36)\n✅ +{win_amount} Z"
    update_z_balance(user_id, win_amount)
    await update.message.reply_text(text)
    update_stats(user_id, bet)

async def play_compare(update, bet, comp_type):
    user_id = update.effective_user.id
    d1, d2 = roll_dice(2)
    if comp_type == "first":
        win = d1 > d2
    else:
        win = d2 > d1
    if win and d1 != d2:
        win_amount = bet * 2.4
        update_z_balance(user_id, win_amount)
        await update.message.reply_text(f"🎲 {d1} и {d2}\n✅ +{win_amount} Z")
    else:
        update_z_balance(user_id, -bet)
        await update.message.reply_text(f"🎲 {d1} и {d2}\n❌ -{bet} Z")
    update_stats(user_id, bet)

async def play_both_parity(update, bet, parity_type):
    user_id = update.effective_user.id
    d1, d2 = roll_dice(2)
    if parity_type == "even":
        win = d1 % 2 == 0 and d2 % 2 == 0
    else:
        win = d1 % 2 == 1 and d2 % 2 == 1
    if win:
        win_amount = bet * 4
        update_z_balance(user_id, win_amount)
        await update.message.reply_text(f"🎲 {d1} и {d2}\n✅ +{win_amount} Z")
    else:
        update_z_balance(user_id, -bet)
        await update.message.reply_text(f"🎲 {d1} и {d2}\n❌ -{bet} Z")
    update_stats(user_id, bet)

async def play_three_dice(update, bet, parity_type):
    user_id = update.effective_user.id
    d1, d2, d3 = roll_dice(3)
    if parity_type == "even":
        win = d1 % 2 == 0 and d2 % 2 == 0 and d3 % 2 == 0
    else:
        win = d1 % 2 == 1 and d2 % 2 == 1 and d3 % 2 == 1
    if win:
        win_amount = bet * 6
        update_z_balance(user_id, win_amount)
        await update.message.reply_text(f"🎲 {d1},{d2},{d3}\n✅ +{win_amount} Z")
    else:
        update_z_balance(user_id, -bet)
        await update.message.reply_text(f"🎲 {d1},{d2},{d3}\n❌ -{bet} Z")
    update_stats(user_id, bet)

async def play_six_seven(update, bet):
    user_id = update.effective_user.id
    d1, d2, d3 = roll_dice(3)
    if d1 == 6 and d2 + d3 == 7:
        win_amount = bet * 10
        update_z_balance(user_id, win_amount)
        await update.message.reply_text(f"🎲 {d1},{d2},{d3}\n✅ {d1}=6, {d2}+{d3}=7\n✅ +{win_amount} Z")
    else:
        update_z_balance(user_id, -bet)
        await update.message.reply_text(f"🎲 {d1},{d2},{d3}\n❌ -{bet} Z")
    update_stats(user_id, bet)

async def play_number(update, bet):
    user_id = update.effective_user.id
    d = roll_dice(1)[0]
    await update.message.reply_text(f"🎲 Выпало: {d}\nВведите число от 1 до 6:")
    context.user_data['awaiting_number'] = True
    context.user_data['bet'] = bet

async def play_numbers(update, bet):
    await update.message.reply_text("Введите числа через запятую (например: 2,4,6):")
    context.user_data['awaiting_numbers'] = True
    context.user_data['bet'] = bet

# ========== КЛАВИАТУРЫ ==========
def main_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("🎮 Играть", callback_data="main_play")],
        [InlineKeyboardButton("👤 Профиль", callback_data="main_profile")],
        [InlineKeyboardButton("🔙 Выход", callback_data="exit")]
    ])

def play_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("🎲 1 куб", callback_data="game_1dice")],
        [InlineKeyboardButton("🎲🎲 2 куба", callback_data="game_2dice")],
        [InlineKeyboardButton("🎲🎲🎲 3 куба", callback_data="game_3dice")],
        [InlineKeyboardButton("🔢 На число", callback_data="game_number")],
        [InlineKeyboardButton("📊 Числа", callback_data="game_numbers")],
        [InlineKeyboardButton("➕➖ 7", callback_data="game_sum7")],
        [InlineKeyboardButton("📐 18,36", callback_data="game_product")],
        [InlineKeyboardButton("🔙 Назад", callback_data="back_main")]
    ])

def second_dice_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("📊 Сумма (<7,=7,>7)", callback_data="sum7")],
        [InlineKeyboardButton("📐 Произведение (1-18,19-36)", callback_data="product")],
        [InlineKeyboardButton("⚖️ Сравнение (> <)", callback_data="compare")],
        [InlineKeyboardButton("🔄 Оба чёт/нечет", callback_data="both_parity")],
        [InlineKeyboardButton("🔙 Назад", callback_data="back_play")]
    ])

def first_dice_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("📉 Меньше (x2)", callback_data="less")],
        [InlineKeyboardButton("📈 Больше (x2)", callback_data="more")],
        [InlineKeyboardButton("🔴 Чёт (x2)", callback_data="even")],
        [InlineKeyboardButton("⚫ Нечёт (x2)", callback_data="odd")],
        [InlineKeyboardButton("🎯 Точное число (x5)", callback_data="exact")],
        [InlineKeyboardButton("🔙 Назад", callback_data="back_play")]
    ])

def third_dice_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("3 чётных (x6)", callback_data="three_even")],
        [InlineKeyboardButton("3 нечётных (x6)", callback_data="three_odd")],
        [InlineKeyboardButton("6&7 (x10)", callback_data="six_seven")],
        [InlineKeyboardButton("🔙 Назад", callback_data="back_play")]
    ])

def compare_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("1й > 2го (x2.4)", callback_data="first_greater")],
        [InlineKeyboardButton("2й > 1го (x2.4)", callback_data="second_greater")],
        [InlineKeyboardButton("🔙 Назад", callback_data="back_second")]
    ])

def both_parity_menu():
    return InlineKeyboardMarkup([
        [InlineKeyboardButton("Оба чётные (x4)", callback_data="both_even")],
        [InlineKeyboardButton("Оба нечётные (x4)", callback_data="both_odd")],
        [InlineKeyboardButton("🔙 Назад", callback_data="back_second")]
    ])

# ========== КОМАНДЫ ==========
async def start(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user_id = update.effective_user.id
    if not get_user(user_id):
        create_user(user_id, update.effective_user.username, update.effective_user.first_name, update.effective_user.last_name)
    await update.message.reply_text("🎰 Добро пожаловать в ZOV Casino!\nИспользуй кнопки ниже:", reply_markup=main_menu())

async def bonus_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user_id = update.effective_user.id
    if give_bonus(user_id):
        await update.message.reply_text(f"🎁 +{BONUS_Z_COINS} Z монет!")
    else:
        await update.message.reply_text("⏳ Бонус раз в 24 часа")

async def balance_command(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user = get_user(update.effective_user.id)
    await update.message.reply_text(f"🪙 Z: {user[5]}\n💵 USD: {user[6]}")

# ========== CALLBACK ==========
async def callback(update: Update, context: ContextTypes.DEFAULT_TYPE):
    query = update.callback_query
    await query.answer()
    data = query.data
    user_id = query.from_user.id
    user = get_user(user_id)
    bet = user[13]

    if data == "main_play":
        await query.edit_message_text("Выбери игру:", reply_markup=play_menu())
    elif data == "main_profile":
        days = (datetime.now() - datetime.fromisoformat(user[9])).days
        await query.edit_message_text(f"👤 #{user[4]}\n🪙 {user[5]} Z\n💵 {user[6]} USD\n📊 Сыграно: {user[7]}\n📅 {days} дней", reply_markup=main_menu())
    elif data == "back_main":
        await query.edit_message_text("Главное меню:", reply_markup=main_menu())
    elif data == "back_play":
        await query.edit_message_text("Выбери игру:", reply_markup=play_menu())
    elif data == "back_second":
        await query.edit_message_text("🎲🎲 2 куба:", reply_markup=second_dice_menu())
    elif data == "game_1dice":
        await query.edit_message_text("Выбери ставку:", reply_markup=first_dice_menu())
    elif data == "game_2dice":
        await query.edit_message_text("Выбери игру:", reply_markup=second_dice_menu())
    elif data == "game_3dice":
        await query.edit_message_text("Выбери игру:", reply_markup=third_dice_menu())
    elif data == "game_number":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'number'
    elif data == "game_numbers":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'numbers'
    elif data == "game_sum7":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'sum7'
    elif data == "game_product":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'product'
    elif data in ["less", "more", "even", "odd"]:
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = data
    elif data == "exact":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'exact'
    elif data == "sum7":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'sum7'
    elif data == "product":
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = 'product'
    elif data == "compare":
        await query.edit_message_text("Сравнение кубов:", reply_markup=compare_menu())
    elif data == "both_parity":
        await query.edit_message_text("Чётность двух кубов:", reply_markup=both_parity_menu())
    elif data in ["first_greater", "second_greater"]:
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = data
    elif data in ["both_even", "both_odd"]:
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = data
    elif data in ["three_even", "three_odd", "six_seven"]:
        await query.message.reply_text("Введите сумму ставки:")
        context.user_data['game'] = data
    elif data == "exit":
        await query.edit_message_text("До свидания!", reply_markup=None)

async def handle_message(update: Update, context: ContextTypes.DEFAULT_TYPE):
    user_id = update.effective_user.id
    if 'game' not in context.user_data:
        return
    game = context.user_data.pop('game')
    try:
        bet = float(update.message.text)
    except:
        await update.message.reply_text("Введите число!")
        return

    if game == "less":
        await play_cube(update, context, bet, "less")
    elif game == "more":
        await play_cube(update, context, bet, "more")
    elif game == "even":
        await play_cube(update, context, bet, "even")
    elif game == "odd":
        await play_cube(update, context, bet, "odd")
    elif game == "exact":
        await update.message.reply_text("Введите число от 1 до 6:")
        context.user_data['exact_num'] = bet
        context.user_data['game'] = 'exact_num'
    elif game == 'exact_num':
        try:
            num = int(update.message.text)
            if 1 <= num <= 6:
                bet = context.user_data.pop('exact_num')
                await play_cube(update, context, bet, "exact", num)
            else:
                await update.message.reply_text("Число от 1 до 6!")
        except:
            await update.message.reply_text("Ошибка!")
    elif game == "sum7":
        await play_sum7(update, bet)
    elif game == "product":
        await play_product(update, bet)
    elif game == "first_greater":
        await play_compare(update, bet, "first")
    elif game == "second_greater":
        await play_compare(update, bet, "second")
    elif game == "both_even":
        await play_both_parity(update, bet, "even")
    elif game == "both_odd":
        await play_both_parity(update, bet, "odd")
    elif game == "three_even":
        await play_three_dice(update, bet, "even")
    elif game == "three_odd":
        await play_three_dice(update, bet, "odd")
    elif game == "six_seven":
        await play_six_seven(update, bet)
    elif game == "number":
        await play_number(update, context, bet)
    elif game == "numbers":
        await play_numbers(update, context, bet)

    await update.message.reply_text("Главное меню:", reply_markup=main_menu())

def main():
    app = Application.builder().token(BOT_TOKEN).build()
    app.add_handler(CommandHandler("start", start))
    app.add_handler(CommandHandler("bonus", bonus_command))
    app.add_handler(CommandHandler("balance", balance_command))
    app.add_handler(CallbackQueryHandler(callback))
    app.add_handler(MessageHandler(None, handle_message))
    print("✅ ZOV Casino запущен!")
    app.run_polling()

if __name__ == "__main__":
    main()