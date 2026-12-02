-- Usuários criados no Auth antes do gatilho de perfis ganham perfil agora.
-- O primeiro (mais antigo) vira admin; os demais, garçom, até um admin mudar.
insert into public.perfis (id, nome, papel)
select u.id,
       coalesce(u.raw_user_meta_data->>'nome', split_part(u.email, '@', 1)),
       case when row_number() over (order by u.created_at) = 1 and not exists (select 1 from public.perfis) then 'admin' else 'garcom' end
from auth.users u
where not exists (select 1 from public.perfis p where p.id = u.id)
order by u.created_at;
