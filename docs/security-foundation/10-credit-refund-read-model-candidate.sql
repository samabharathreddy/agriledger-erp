-- STAGING ONLY. Explicit tenant-scoped read models; no direct private table access.
begin;
create function private.agri_read_customer_credit_v1(p_shop uuid,p_customer uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare items jsonb; available numeric; refundable numeric;
begin
 if not (private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_READ') or private.agri_has_shop_permission(p_shop,'FARMER_CREDIT_APPLY')) then raise exception 'Not authorized'; end if;
 if not exists(select 1 from public.agri_customers where shop_id=p_shop and id=p_customer) then raise exception 'Customer not found'; end if;
 select coalesce(sum(c.remaining_amount),0),coalesce(sum(c.refundable_remaining),0),coalesce(jsonb_agg(
 jsonb_build_object('credit_id',c.id,'source_invoice_id',c.invoice_id,'source_invoice_number',i.invoice_number,'credit_date',c.credit_date,'original',c.original_amount,'available',c.remaining_amount,'refundable',c.refundable_remaining,
 'allocations',coalesce((select jsonb_agg(jsonb_build_object('invoice_id',a.invoice_id,'invoice_number',b.invoice_number,'date',a.allocation_date,'amount',a.amount) order by a.allocation_date,a.id) from private.agri_customer_credit_allocations a join public.agri_sales_invoices b on b.shop_id=a.shop_id and b.id=a.invoice_id where a.shop_id=c.shop_id and a.credit_id=c.id),'[]'::jsonb),
 'refunds',coalesce((select jsonb_agg(jsonb_build_object('refund_id',r.id,'number',r.refund_number,'date',r.refund_date,'amount',r.amount,'status',r.status) order by r.refund_date,r.id) from private.agri_customer_credit_refunds r where r.shop_id=c.shop_id and r.credit_id=c.id),'[]'::jsonb))
 order by c.credit_date,c.id),'[]'::jsonb)
 into available,refundable,items from private.agri_customer_credit_events c join public.agri_sales_invoices i on i.shop_id=c.shop_id and i.id=c.invoice_id where c.shop_id=p_shop and c.customer_id=p_customer;
 return jsonb_build_object('customer_id',p_customer,'shop_id',p_shop,'credit_available',available,'refundable_money',refundable,'credits',items);
end $$;
revoke all on function private.agri_read_customer_credit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function private.agri_read_customer_credit_v1(uuid,uuid) to authenticated;
create function public.agri_read_customer_credit_v1(p_shop uuid,p_customer uuid) returns jsonb language sql stable security invoker set search_path='' as $$select private.agri_read_customer_credit_v1(p_shop,p_customer)$$;
revoke all on function public.agri_read_customer_credit_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.agri_read_customer_credit_v1(uuid,uuid) to authenticated;

create function private.agri_read_customer_refund_cashbook_v1(p_shop uuid,p_branch uuid,p_from date,p_to date)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare items jsonb; total numeric;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_READ') then raise exception 'Not authorized'; end if;
 if p_from is null or p_to is null or p_from>p_to or p_to-p_from>366 or not exists(select 1 from public.agri_branches where shop_id=p_shop and id=p_branch) then raise exception 'Valid branch and date range required'; end if;
 select coalesce(sum(case when status='POSTED' then amount else 0 end),0),coalesce(jsonb_agg(jsonb_build_object('id',id,'number',refund_number,'customer_id',customer_id,'date',refund_date,'method',method,'reference',reference_no,'original_amount',amount,'status',status,'money_out',case when status='POSTED' then amount else 0 end) order by refund_date,id),'[]'::jsonb)
 into total,items from private.agri_customer_credit_refunds where shop_id=p_shop and branch_id=p_branch and refund_date between p_from and p_to;
 return jsonb_build_object('money_out',total,'refunds',items);
end $$;
revoke all on function private.agri_read_customer_refund_cashbook_v1(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function private.agri_read_customer_refund_cashbook_v1(uuid,uuid,date,date) to authenticated;
create function public.agri_read_customer_refund_cashbook_v1(p_shop uuid,p_branch uuid,p_from date,p_to date) returns jsonb language sql stable security invoker set search_path='' as $$select private.agri_read_customer_refund_cashbook_v1(p_shop,p_branch,p_from,p_to)$$;
revoke all on function public.agri_read_customer_refund_cashbook_v1(uuid,uuid,date,date) from public,anon,authenticated;
grant execute on function public.agri_read_customer_refund_cashbook_v1(uuid,uuid,date,date) to authenticated;

create function private.agri_read_sales_transaction_audit_v1(p_shop uuid,p_request uuid,p_kind text)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare key text; found_request boolean:=false; items jsonb;
begin
 if not private.agri_has_shop_permission(p_shop,'FARMER_PAYMENT_AUDIT_READ') then raise exception 'Not authorized'; end if;
 if p_request is null then raise exception 'Request not found'; end if;
 case p_kind
 when 'SALE' then key:='SALE:'||p_request::text; found_request:=exists(select 1 from private.agri_sale_requests where shop_id=p_shop and request_id=p_request and result is not null);
 when 'SALE_CANCEL' then key:='SALE-CANCEL:'||p_request::text; found_request:=exists(select 1 from private.agri_sale_cancellations where shop_id=p_shop and request_id=p_request and result is not null);
 when 'CREDIT_APPLY' then key:='CREDIT-APPLY:'||p_request::text; found_request:=exists(select 1 from private.agri_customer_credit_allocations where shop_id=p_shop and request_id=p_request and result is not null);
 when 'CUSTOMER_REFUND' then key:='CUSTOMER-REFUND:'||p_request::text; found_request:=exists(select 1 from private.agri_customer_credit_refunds where shop_id=p_shop and request_id=p_request and result is not null);
 when 'REFUND_REVERSAL' then key:='REFUND-REVERSAL:'||p_request::text; found_request:=exists(select 1 from private.agri_customer_refund_reversals where shop_id=p_shop and request_id=p_request and result is not null);
 else raise exception 'Unknown transaction type';
 end case;
 if not found_request then raise exception 'Request not found'; end if;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'employee_id',actor_user_id,'auth_actor_id',auth_actor_id,'action',action,'table',entity_table,'entity_id',entity_id,'before',old_data,'after',new_data,'reason',change_reason,'created_at',created_at) order by id),'[]'::jsonb)
 into items from public.agri_audit_logs where shop_id=p_shop and request_id=key;
 return items;
end $$;
revoke all on function private.agri_read_sales_transaction_audit_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function private.agri_read_sales_transaction_audit_v1(uuid,uuid,text) to authenticated;
create function public.agri_read_sales_transaction_audit_v1(p_shop uuid,p_request uuid,p_kind text) returns jsonb language sql stable security invoker set search_path='' as $$select private.agri_read_sales_transaction_audit_v1(p_shop,p_request,p_kind)$$;
revoke all on function public.agri_read_sales_transaction_audit_v1(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.agri_read_sales_transaction_audit_v1(uuid,uuid,text) to authenticated;
commit;
