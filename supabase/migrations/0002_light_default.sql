-- The CVI look is paper (light) by default; ink (dark) is a choice.
alter table public.profiles alter column theme set default 'light';
update public.profiles set theme = 'light' where theme = 'dark';
