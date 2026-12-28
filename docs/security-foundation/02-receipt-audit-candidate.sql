-- STAGING CANDIDATE ONLY. Apply after 01 in disposable QA database.
begin;
create or replace function private.agri_read_receipt_v1(p_shop uuid,p_payment uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare v_receipt public.agri_payments%rowtype; v_allocations jsonb; v_journal jsonb;
begin
 if not (private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_READ') or private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_POST')) then
   raise exception 'Not authorized';
 end if;
 select * into v_receipt from public.agri_payments where shop_id=p_shop and id=p_payment and party_type='CUSTOMER' and direction='IN';
 if not found then raise exception 'Receipt not found'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('invoice_id',a.sales_invoice_id,'invoice_number',i.invoice_number,'amount',a.allocated_amount) order by a.id),'[]'::jsonb)
 into v_allocations from public.agri_payment_allocations a
 join public.agri_sales_invoices i on i.shop_id=a.shop_id and i.id=a.sales_invoice_id
 where a.shop_id=p_shop and a.payment_id=p_payment;
 select coalesce(jsonb_agg(jsonb_build_object('journal_id',j.id,'debit',totals.debit,'credit',totals.credit) order by j.id),'[]'::jsonb)
 into v_journal from public.agri_journal_entries j cross join lateral(
   select coalesce(sum(l.debit),0) debit,coalesce(sum(l.credit),0) credit
   from public.agri_journal_lines l where l.shop_id=j.shop_id and l.journal_entry_id=j.id
 ) totals where j.shop_id=p_shop and j.source_type='PAYMENT' and j.source_id=p_payment;
 return jsonb_build_object('payment_id',v_receipt.id,'payment_number',v_receipt.payment_number,'payment_date',v_receipt.payment_date,
  'customer_id',v_receipt.customer_id,'amount',v_receipt.amount,'method',v_receipt.method,'status',v_receipt.status,
  'allocations',v_allocations,'journals',v_journal);
end $$;
revoke all on function private.agri_read_receipt_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function private.agri_read_receipt_v1(uuid,uuid) to authenticated;
create or replace function public.agri_read_receipt_v1(p_shop uuid,p_payment uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.agri_read_receipt_v1(p_shop,p_payment);
$$;
revoke all on function public.agri_read_receipt_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agri_read_receipt_v1(uuid,uuid) to authenticated;

create or replace function private.agri_read_receipt_audit_v1(p_shop uuid,p_request uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare history jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_AUDIT_READ') then raise exception 'Not authorized'; end if;
 if not exists(select 1 from private.agri_payment_requests where shop_id=p_shop and request_id=p_request) then
   raise exception 'Receipt request not found';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'employee_id',actor_user_id,'auth_actor_id',auth_actor_id,'action',action,
  'table',entity_table,'entity_id',entity_id,'before',old_data,'after',new_data,'reason',change_reason,'created_at',created_at) order by id),'[]'::jsonb)
 into history from public.agri_audit_logs where shop_id=p_shop and request_id=p_request::text;
 return history;
end $$;
revoke all on function private.agri_read_receipt_audit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function private.agri_read_receipt_audit_v1(uuid,uuid) to authenticated;
create or replace function public.agri_read_receipt_audit_v1(p_shop uuid,p_request uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select private.agri_read_receipt_audit_v1(p_shop,p_request);
$$;
revoke all on function public.agri_read_receipt_audit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agri_read_receipt_audit_v1(uuid,uuid) to authenticated;
commit;
