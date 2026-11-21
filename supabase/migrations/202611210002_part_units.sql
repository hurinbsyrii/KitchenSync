begin;

alter table public.ingredients drop constraint ingredients_unit_check;
alter table public.ingredients add constraint ingredients_unit_check
  check (
    unit in ('kg','g','litre','l','ml','pcs','pack','part')
    or unit ~ '^part \([^()]{1,60}\)$'
  );

commit;
