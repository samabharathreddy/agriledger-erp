-- Each firm portion uses exact existing allocations, matched source bill firm
-- and matched farmer identity. Unallocated or partially matched source receipts
-- are left for review; no invented firm or payment.
begin;
with a as (
 select r.workspace_id,r.import_id,r.source_key,r.amount_paise,r.party_id,
 count(l.line_no)::int n,coalesce(sum(l.amount_paise),0) allocated,count(distinct l.firm_id)::int firms,
 count(l.line_no) filter(where l.firm_id is null or l.sale_source_key is null or l.amount_paise<=0
 or b.firm_id is distinct from l.firm_id or coalesce(b.party_id,case when i.status='IDENTITY_MATCHED' then i.candidate_party_id end) is distinct from r.party_id)::int invalid
 from agri_core.import_receipts r
 left join agri_core.import_receipt_allocations l on l.workspace_id=r.workspace_id and l.import_id=r.import_id and l.receipt_source_key=r.source_key
 left join agri_core.import_sales_records b on b.workspace_id=l.workspace_id and b.import_id=l.import_id and b.source_key=l.sale_source_key
 left join agri_core.import_invoice_party_review i on i.workspace_id=b.workspace_id and i.import_id=b.import_id and i.sale_source_key=b.source_key
 group by r.workspace_id,r.import_id,r.source_key,r.amount_paise,r.party_id
)
insert into agri_core.import_receipt_firm_review(workspace_id,import_id,receipt_source_key,receipt_paise,allocated_paise,allocation_count,invalid_count,firm_count,status)
select workspace_id,import_id,source_key,amount_paise,allocated,n,invalid,firms,
 case when n=0 then 'NO_ALLOCATIONS' when n>0 and invalid=0 and allocated=amount_paise and amount_paise>0 and party_id is not null and firms=1 then 'FULL_SINGLE_FIRM'
 when n>0 and invalid=0 and allocated=amount_paise and amount_paise>0 and party_id is not null and firms>1 then 'FULL_SPLIT_FIRMS' else 'REVIEW' end
from a on conflict do nothing;
insert into agri_core.import_receipt_firm_parts(workspace_id,import_id,receipt_source_key,firm_id,amount_paise,allocation_count)
select l.workspace_id,l.import_id,l.receipt_source_key,l.firm_id,sum(l.amount_paise),count(*)::int
from agri_core.import_receipt_allocations l join agri_core.import_receipt_firm_review r
 on r.workspace_id=l.workspace_id and r.import_id=l.import_id and r.receipt_source_key=l.receipt_source_key
where r.status in ('FULL_SINGLE_FIRM','FULL_SPLIT_FIRMS')
group by l.workspace_id,l.import_id,l.receipt_source_key,l.firm_id on conflict do nothing;
do $$ begin
 if exists(select 1 from agri_core.import_receipt_firm_review r
 where r.status in ('FULL_SINGLE_FIRM','FULL_SPLIT_FIRMS')
 and (r.receipt_paise is distinct from (select sum(p.amount_paise) from agri_core.import_receipt_firm_parts p where p.workspace_id=r.workspace_id and p.import_id=r.import_id and p.receipt_source_key=r.receipt_source_key)
 or r.firm_count is distinct from (select count(*)::int from agri_core.import_receipt_firm_parts p where p.workspace_id=r.workspace_id and p.import_id=r.import_id and p.receipt_source_key=r.receipt_source_key)))
 then raise exception 'Firm-part totals mismatch'; end if;
end $$;
commit;
