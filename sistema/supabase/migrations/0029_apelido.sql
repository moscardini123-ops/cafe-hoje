-- Como o bot chama cada pessoa no agradecimento (o nome do Telegram nem sempre é um nome: "Cafe Da Mantiqueira").
alter table public.telegram_usuarios add column if not exists apelido text;
