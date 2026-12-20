"""Tests for the my_bank services: each one maps to a My Bank API endpoint."""
from __future__ import annotations

import pytest
from homeassistant.exceptions import HomeAssistantError
from homeassistant.setup import async_setup_component

from custom_components.my_bank.const import DOMAIN

from .conftest import ACCOUNTS, API


async def _call(hass, service, data, return_response=False):
    return await hass.services.async_call(DOMAIN, service, data, blocking=True, return_response=return_response)


_REFRESH = (f"{API}/accounts", f"{API}/schedules", f"{API}/schedules/upcoming?days=30")


def _last(aioclient_mock):
    """Last call other than the coordinator refresh that follows every write
    (GET /accounts, then /schedules and /schedules/upcoming)."""
    calls, i, raw = [], 0, aioclient_mock.mock_calls
    while i < len(raw):
        if raw[i][0] == "GET" and str(raw[i][1]) == _REFRESH[0]:
            i += 1
            while i < len(raw) and raw[i][0] == "GET" and str(raw[i][1]) in _REFRESH[1:]:
                i += 1
            continue
        calls.append(raw[i])
        i += 1
    method, url, body, _headers = calls[-1]
    return method, str(url), body


async def test_services_need_a_loaded_entry(hass):
    await async_setup_component(hass, DOMAIN, {})
    with pytest.raises(HomeAssistantError) as err:
        await _call(hass, "list_categories", {}, return_response=True)
    assert err.value.translation_key == "not_loaded"


async def test_create_transaction_body(hass, aioclient_mock, loaded_entry):
    aioclient_mock.post(f"{API}/transactions", json={"id": 9})

    result = await _call(
        hass,
        "create_transaction",
        {"account_id": "1", "date": "2026-10-06", "amount": -14.8, "payee_name": "Supermarché", "category_id": 3, "state": "1"},
        return_response=True,
    )

    assert result == {"id": 9}
    method, url, body = _last(aioclient_mock)
    assert (method, url) == ("POST", f"{API}/transactions")
    assert body == {"account_id": 1, "date": "2026-10-06", "amount": "-14.8", "payee_name": "Supermarché", "category_id": 3, "state": 1}


async def test_create_account_defaults_currency_to_hass(hass, aioclient_mock, loaded_entry):
    """No currency given: use the one set in HA's own settings, not the API's own EUR default."""
    hass.config.currency = "USD"
    aioclient_mock.post(f"{API}/accounts", json={"id": 3})

    await _call(hass, "create_account", {"name": "Compte US"})

    method, url, body = _last(aioclient_mock)
    assert (method, url) == ("POST", f"{API}/accounts")
    assert body == {"name": "Compte US", "currency": "USD"}


async def test_create_account_keeps_explicit_currency(hass, aioclient_mock, loaded_entry):
    hass.config.currency = "USD"
    aioclient_mock.post(f"{API}/accounts", json={"id": 3})

    await _call(hass, "create_account", {"name": "Compte courant", "currency": "gbp"})

    assert _last(aioclient_mock)[2] == {"name": "Compte courant", "currency": "GBP"}


async def test_update_account_does_not_force_a_currency(hass, aioclient_mock, loaded_entry):
    """Only `create_account` defaults to HA's currency; an update must not silently change it."""
    aioclient_mock.patch(f"{API}/accounts/1", json={"id": 1})

    await _call(hass, "update_account", {"account_id": 1, "name": "CC"})

    assert _last(aioclient_mock)[2] == {"name": "CC"}


async def test_update_transaction_moves_id_to_path_and_keeps_nulls(hass, aioclient_mock, loaded_entry):
    aioclient_mock.patch(f"{API}/transactions/5", json={"id": 5})

    await _call(hass, "update_transaction", {"transaction_id": 5, "category_id": None, "label": "x"})

    method, url, body = _last(aioclient_mock)
    assert (method, url) == ("PATCH", f"{API}/transactions/5")
    assert body == {"category_id": None, "label": "x"}


async def test_splits_are_passed_through(hass, aioclient_mock, loaded_entry):
    aioclient_mock.patch(f"{API}/transactions/5", json={"id": 5})
    splits = [{"amount": "-10", "category_id": 1}, {"amount": "-20", "class_id": None, "label": "b"}]

    await _call(hass, "update_transaction", {"transaction_id": 5, "amount": "-30", "splits": splits})

    assert _last(aioclient_mock)[2] == {"amount": "-30", "splits": splits}


async def test_state_and_transfer_and_delete(hass, aioclient_mock, loaded_entry):
    aioclient_mock.patch(f"{API}/transactions/5/state", json={"id": 5, "state": 2})
    aioclient_mock.post(f"{API}/transactions/state", json=[{"id": 5}, {"id": 6}])
    aioclient_mock.post(f"{API}/transfers", json={"source": {}, "destination": {}})
    aioclient_mock.delete(f"{API}/transactions/5", status=204)

    await _call(hass, "set_transaction_state", {"transaction_id": 5, "state": 2})
    assert _last(aioclient_mock)[2] == {"state": 2}
    bulk = await _call(hass, "set_transactions_state", {"ids": [5, 6], "state": 1}, return_response=True)
    assert bulk == {"items": [{"id": 5}, {"id": 6}]}
    await _call(
        hass, "create_transfer", {"from_account_id": 1, "to_account_id": 2, "date": "2026-10-06", "amount": "200"}
    )
    assert _last(aioclient_mock)[2] == {"from_account_id": 1, "to_account_id": 2, "date": "2026-10-06", "amount": "200"}
    await _call(hass, "delete_transaction", {"transaction_id": 5})
    assert _last(aioclient_mock)[:2] == ("DELETE", f"{API}/transactions/5")


async def test_categorize_transactions(hass, aioclient_mock, loaded_entry):
    aioclient_mock.post(f"{API}/transactions/categorize", json={"updated": [{"id": 5}, {"id": 6}], "skipped_split_ids": []})

    result = await _call(hass, "categorize_transactions", {"ids": [5, 6], "category_id": 3}, return_response=True)

    assert result == {"updated": [{"id": 5}, {"id": 6}], "skipped_split_ids": []}
    assert _last(aioclient_mock)[:2] == ("POST", f"{API}/transactions/categorize")
    assert _last(aioclient_mock)[2] == {"ids": [5, 6], "category_id": 3}


async def test_invalid_state_rejected_before_any_call(hass, aioclient_mock, loaded_entry):
    calls = len(aioclient_mock.mock_calls)
    with pytest.raises(Exception):
        await _call(hass, "set_transaction_state", {"transaction_id": 5, "state": 3})
    assert len(aioclient_mock.mock_calls) == calls


async def test_api_error_becomes_homeassistant_error(hass, aioclient_mock, loaded_entry):
    aioclient_mock.delete(f"{API}/transactions/5", status=409, json={"detail": "Opération rapprochée : …"})
    with pytest.raises(HomeAssistantError, match="Opération rapprochée"):
        await _call(hass, "delete_transaction", {"transaction_id": 5})


async def test_write_refreshes_balances(hass, aioclient_mock, loaded_entry):
    aioclient_mock.post(f"{API}/transactions", json={"id": 9})
    before = sum(1 for c in aioclient_mock.mock_calls if str(c[1]).endswith("/accounts"))

    await _call(hass, "create_transaction", {"account_id": 1, "date": "2026-10-06", "amount": "-1"})
    await loaded_entry.runtime_data.async_refresh()  # debounced refresh, forced here
    await hass.async_block_till_done()

    assert sum(1 for c in aioclient_mock.mock_calls if str(c[1]).endswith("/accounts")) > before


async def test_list_services_wrap_arrays(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/categories", json=[{"id": 1, "path": "Loisirs"}])
    assert await _call(hass, "list_categories", {}, return_response=True) == {"items": [{"id": 1, "path": "Loisirs"}]}


async def test_list_account_transactions_query(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/accounts/1/transactions", json={"account_id": 1, "items": []})

    result = await _call(
        hass,
        "list_account_transactions",
        {"account_id": 1, "start": "2026-10-01", "state": [0, 1], "order": "desc"},
        return_response=True,
    )

    assert result == {"account_id": 1, "items": []}
    _method, url, _body, _h = aioclient_mock.mock_calls[-1]
    assert url.path == "/api/v1/accounts/1/transactions"
    assert url.query.getall("state") == ["0", "1"]
    assert url.query["start"] == "2026-10-01" and url.query["order"] == "desc"


async def test_search_booleans_are_lowercase(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/transactions", json={"total": 0, "items": []})
    await _call(
        hass, "search_transactions", {"category_id": 3, "include_subcategories": False, "limit": 1}, return_response=True
    )
    url = aioclient_mock.mock_calls[-1][1]
    assert url.query["include_subcategories"] == "false" and url.query["limit"] == "1"


async def test_list_accounts(hass, aioclient_mock, loaded_entry):
    result = await _call(hass, "list_accounts", {}, return_response=True)
    assert result == {"items": ACCOUNTS}


async def test_schedule_services(hass, aioclient_mock, loaded_entry):
    aioclient_mock.post(f"{API}/schedules", json={"id": 4})
    aioclient_mock.put(f"{API}/schedules/4/occurrences", json={"schedule_id": 4, "items": []})
    aioclient_mock.post(f"{API}/schedules/4/occurrences/2/skip", json={"schedule_id": 4, "items": []})
    aioclient_mock.delete(f"{API}/schedules/4/occurrences/2/skip", json={"schedule_id": 4, "items": []})
    aioclient_mock.post(f"{API}/schedules/4/occurrences/3/generate", json={"created": [{"id": 50}]})
    aioclient_mock.get(f"{API}/schedules/upcoming", json=[{"schedule_id": 4, "rank": 3}])

    await _call(
        hass,
        "create_schedule",
        {"account_id": 1, "label": "Prêt", "start_date": "2026-11-05", "amount": "-300", "mode": "installments", "end_mode": "count", "count": "24"},
    )
    assert _last(aioclient_mock)[2] == {
        "account_id": 1, "label": "Prêt", "start_date": "2026-11-05", "amount": "-300", "mode": "installments", "end_mode": "count", "count": 24,
    }
    grid = [{"rank": "1", "amount": "-150"}, {"rank": 2, "amount": "-150", "date": "2027-09-01"}]
    await _call(hass, "set_schedule_occurrences", {"schedule_id": 4, "items": grid})
    assert _last(aioclient_mock) == (
        "PUT", f"{API}/schedules/4/occurrences", {"items": [{"rank": 1, "amount": "-150"}, {"rank": 2, "amount": "-150", "date": "2027-09-01"}]}
    )
    await _call(hass, "skip_occurrence", {"schedule_id": 4, "rank": 2})
    assert _last(aioclient_mock)[:2] == ("POST", f"{API}/schedules/4/occurrences/2/skip")
    await _call(hass, "restore_occurrence", {"schedule_id": 4, "rank": 2})
    assert _last(aioclient_mock)[:2] == ("DELETE", f"{API}/schedules/4/occurrences/2/skip")
    created = await _call(hass, "generate_occurrence", {"schedule_id": 4, "rank": 3}, return_response=True)
    assert created == {"created": [{"id": 50}]}
    upcoming = await _call(hass, "list_upcoming_occurrences", {"days": 15}, return_response=True)
    assert upcoming == {"items": [{"schedule_id": 4, "rank": 3}]}
    assert str(_last(aioclient_mock)[1]).endswith("/schedules/upcoming?days=15")


async def test_schedule_settings_services(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/schedules/settings", json={"auto_entry_enabled": True, "auto_entry_days_before_month_start": 5})
    aioclient_mock.patch(f"{API}/schedules/settings", json={"auto_entry_enabled": True, "auto_entry_days_before_month_start": 5})

    result = await _call(hass, "get_schedule_settings", {}, return_response=True)
    assert result == {"auto_entry_enabled": True, "auto_entry_days_before_month_start": 5}
    await _call(hass, "update_schedule_settings", {"auto_entry_enabled": True, "auto_entry_days_before_month_start": 5})
    assert _last(aioclient_mock) == (
        "PATCH", f"{API}/schedules/settings", {"auto_entry_enabled": True, "auto_entry_days_before_month_start": 5}
    )


async def test_budget_services(hass, aioclient_mock, loaded_entry):
    aioclient_mock.put(f"{API}/budgets/2/lines", json={"budget_id": 2, "months": [], "lines": []})
    aioclient_mock.post(f"{API}/budgets/2/copy", json={"id": 3})
    aioclient_mock.get(f"{API}/budgets/2/report", json={"budget": {"id": 2}, "rows": []})

    lines = [{"category_id": "3", "month": "2027-01", "amount": "300"}]
    await _call(hass, "set_budget_lines", {"budget_id": 2, "lines": lines})
    assert _last(aioclient_mock) == ("PUT", f"{API}/budgets/2/lines", {"lines": [{"category_id": 3, "month": "2027-01", "amount": "300"}]})
    copy = await _call(hass, "copy_budget", {"budget_id": 2, "name": "2027"}, return_response=True)
    assert copy == {"id": 3} and _last(aioclient_mock)[2] == {"name": "2027"}
    report = await _call(hass, "get_budget_report", {"budget_id": 2}, return_response=True)
    assert report == {"budget": {"id": 2}, "rows": []}
    with pytest.raises(Exception):
        await _call(hass, "create_budget", {"account_id": 1, "name": "x", "start_month": "janvier"})


async def test_shared_account_services(hass, aioclient_mock, loaded_entry):
    base = f"{API}/shared-accounts"
    aioclient_mock.post(base, json={"id": 7})
    aioclient_mock.patch(f"{base}/7", json={"id": 7, "closed": True})
    aioclient_mock.post(f"{base}/7/expenses", json={"id": 7})
    aioclient_mock.patch(f"{base}/7/expenses/3", json={"id": 7})
    aioclient_mock.delete(f"{base}/7/expenses/3", status=200, json={"id": 7})
    aioclient_mock.post(f"{base}/7/participants", json={"id": 7})
    aioclient_mock.patch(f"{base}/7/participants/2", json={"id": 7})
    aioclient_mock.delete(f"{base}/7/participants/2", status=200, json={"id": 7})
    aioclient_mock.get(f"{base}/7", json={"id": 7, "expenses": []})
    aioclient_mock.get(base, json=[{"id": 7}])

    assert await _call(hass, "create_shared_account", {"name": "Vacances", "participants": ["Alice", "Bruno"]}, return_response=True) == {"id": 7}
    assert _last(aioclient_mock) == ("POST", base, {"name": "Vacances", "participants": ["Alice", "Bruno"]})
    with pytest.raises(Exception):
        await _call(hass, "create_shared_account", {"name": "Seul", "participants": ["Alice"]})
    await _call(hass, "add_shared_expense", {"shared_account_id": 7, "participant_id": "1", "amount": "12,50", "label": "Pain"})
    assert _last(aioclient_mock) == ("POST", f"{base}/7/expenses", {"participant_id": 1, "amount": "12,50", "label": "Pain"})
    await _call(hass, "update_shared_expense", {"shared_account_id": 7, "expense_id": 3, "amount": "13"})
    assert _last(aioclient_mock) == ("PATCH", f"{base}/7/expenses/3", {"amount": "13"})
    await _call(hass, "delete_shared_expense", {"shared_account_id": 7, "expense_id": 3})
    assert _last(aioclient_mock)[:2] == ("DELETE", f"{base}/7/expenses/3")
    await _call(hass, "add_shared_participant", {"shared_account_id": 7, "name": "Chloé"})
    assert _last(aioclient_mock) == ("POST", f"{base}/7/participants", {"name": "Chloé"})
    await _call(hass, "rename_shared_participant", {"shared_account_id": 7, "participant_id": 2, "name": "Chloé B."})
    assert _last(aioclient_mock) == ("PATCH", f"{base}/7/participants/2", {"name": "Chloé B."})
    await _call(hass, "remove_shared_participant", {"shared_account_id": 7, "participant_id": 2})
    assert _last(aioclient_mock)[:2] == ("DELETE", f"{base}/7/participants/2")
    await _call(hass, "update_shared_account", {"shared_account_id": 7, "closed": True})
    assert _last(aioclient_mock) == ("PATCH", f"{base}/7", {"closed": True})
    assert await _call(hass, "get_shared_account", {"shared_account_id": 7}, return_response=True) == {"id": 7, "expenses": []}
    assert await _call(hass, "list_shared_accounts", {}, return_response=True) == {"items": [{"id": 7}]}


async def test_move_services(hass, aioclient_mock, loaded_entry):
    aioclient_mock.post(f"{API}/categories/3/move", json={"transactions": 150, "schedules": 1})
    aioclient_mock.post(f"{API}/accounts/4/move", json={"transactions": 2, "schedules": 0})
    result = await _call(hass, "move_category", {"category_id": "3", "target_id": "8"}, return_response=True)
    assert result == {"transactions": 150, "schedules": 1}
    assert _last(aioclient_mock) == ("POST", f"{API}/categories/3/move", {"target_id": 8})
    await _call(hass, "move_account", {"account_id": 4, "target_id": 1, "include_reconciled": True})
    assert _last(aioclient_mock) == ("POST", f"{API}/accounts/4/move", {"target_id": 1, "include_reconciled": True})


async def test_attachment_link_must_be_http(hass, aioclient_mock, loaded_entry):
    """A javascript: link would run when the card opens it."""
    calls = len(aioclient_mock.mock_calls)
    for url in ("javascript:alert(1)", "data:text/html,x", "facture.pdf"):
        with pytest.raises(Exception):
            await _call(hass, "set_transaction_attachment_link", {"transaction_id": 5, "url": url})
    assert len(aioclient_mock.mock_calls) == calls
    aioclient_mock.put(f"{API}/transactions/5/attachment", json={"kind": "link", "url": "https://example.org/f.pdf"})
    await _call(hass, "set_transaction_attachment_link", {"transaction_id": 5, "url": "https://example.org/f.pdf"})
    assert _last(aioclient_mock) == ("PUT", f"{API}/transactions/5/attachment", {"kind": "link", "url": "https://example.org/f.pdf"})


def _options(default="none", access=None, **extra):
    return {"default_access": default, "access": access or {}, "ending_sensor": False, "balance_sensors": [], **extra}


async def _as_user(hass, user, service, data, **kwargs):
    from homeassistant.core import Context

    return await hass.services.async_call(DOMAIN, service, data, blocking=True, context=Context(user_id=user.id), **kwargs)


async def test_legacy_entry_writes_are_admin_only_reads_are_not(hass, aioclient_mock, loaded_entry, hass_read_only_user):
    """Entry older than 0.16.0 (no `default_access`): `admin_only`, checked by default, as before."""
    from homeassistant.exceptions import Unauthorized

    calls = len(aioclient_mock.mock_calls)
    for service, data in (
        ("delete_account", {"account_id": 1}),
        ("set_transaction_attachment_link", {"transaction_id": 5, "url": "https://example.org/f.pdf"}),
    ):
        with pytest.raises(Unauthorized):
            await _as_user(hass, hass_read_only_user, service, data)
    assert len(aioclient_mock.mock_calls) == calls
    response = await _as_user(hass, hass_read_only_user, "list_accounts", {}, return_response=True)
    assert response == {"items": ACCOUNTS}


async def test_legacy_option_opens_writes_to_every_user(hass, aioclient_mock, loaded_entry, hass_read_only_user):
    hass.config_entries.async_update_entry(loaded_entry, options={"admin_only": False})
    aioclient_mock.delete(f"{API}/accounts/1", status=204)
    await _as_user(hass, hass_read_only_user, "delete_account", {"account_id": 1})
    assert _last(aioclient_mock) == ("DELETE", f"{API}/accounts/1", None)


@pytest.mark.parametrize(
    ("options", "can_read", "can_write"),
    [
        (_options(), False, False),  # nouvelle entrée : rien par défaut
        (_options(default="read"), True, False),
        (_options(default="write"), True, True),
        (_options(default="write", access={"USER": "none"}), False, False),  # niveau propre à l'utilisateur
        (_options(access={"USER": "read"}), True, False),
        (_options(access={"USER": "write"}), True, True),
    ],
)
async def test_access_level_per_user(hass, aioclient_mock, loaded_entry, hass_read_only_user, options, can_read, can_write):
    from homeassistant.exceptions import Unauthorized

    access = {hass_read_only_user.id if k == "USER" else k: v for k, v in options["access"].items()}
    hass.config_entries.async_update_entry(loaded_entry, options={**options, "access": access})
    aioclient_mock.delete(f"{API}/accounts/1", status=204)
    calls = len(aioclient_mock.mock_calls)

    if can_read:
        assert await _as_user(hass, hass_read_only_user, "list_accounts", {}, return_response=True) == {"items": ACCOUNTS}
    else:
        with pytest.raises(Unauthorized):
            await _as_user(hass, hass_read_only_user, "list_accounts", {}, return_response=True)
    if can_write:
        await _as_user(hass, hass_read_only_user, "delete_account", {"account_id": 1})
        assert _last(aioclient_mock) == ("DELETE", f"{API}/accounts/1", None)
    else:
        with pytest.raises(Unauthorized):
            await _as_user(hass, hass_read_only_user, "delete_account", {"account_id": 1})
    if not can_read:
        assert len(aioclient_mock.mock_calls) == calls  # rien n'est parti vers l'API
    expected = "write" if can_write else "read" if can_read else "none"
    assert await _as_user(hass, hass_read_only_user, "get_access", {}, return_response=True) == {"level": expected}


async def test_admins_and_automations_always_have_full_access(hass, aioclient_mock, loaded_entry, hass_admin_user):
    hass.config_entries.async_update_entry(loaded_entry, options=_options(access={hass_admin_user.id: "none"}))
    aioclient_mock.delete(f"{API}/accounts/1", status=204)
    await _as_user(hass, hass_admin_user, "delete_account", {"account_id": 1})
    await _call(hass, "delete_account", {"account_id": 1})  # sans utilisateur : automatisation, script lancé par HA
    assert await _call(hass, "get_access", {}, return_response=True) == {"level": "write"}
    assert await _as_user(hass, hass_admin_user, "get_access", {}, return_response=True) == {"level": "write"}


def _profile(pid, name, position=0):
    return {"id": pid, "name": name, "position": position, "is_default": pid == 1, "accounts": 0, "categories": 0, "classes": 0, "payees": 0}


async def test_options_flow_lists_non_admin_users_and_accounts(hass, aioclient_mock, loaded_entry, hass_admin_user, hass_read_only_user):
    hass_read_only_user.name = "Alice"
    aioclient_mock.get(f"{API}/profiles", json=[_profile(1, "Default")])
    result = await hass.config_entries.options.async_init(loaded_entry.entry_id)
    assert result["type"] == "form" and result["step_id"] == "settings"  # un seul profil : pas de menu
    # Entrée antérieure à 0.16.0 : les réglages affichés reproduisent le comportement d'avant
    defaults = result["data_schema"]({"users": {}, "sensors": {}, "due": {}, "profiles": {}})
    assert defaults["users"] == {"default_access": "read", "Alice": "read"}  # pas les administrateurs
    assert defaults["sensors"] == {"ending_sensor": True, "balance_sensors": ["1", "2"]}
    assert defaults["due"] == {"due_warning_days": 7}

    result = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {
            "users": {"default_access": "none", "Alice": "read"},
            "sensors": {"ending_sensor": False, "balance_sensors": ["2"]},
            "due": {"due_warning_days": 3},
            "profiles": {"Default": "Default"},
        },
    )
    await hass.async_block_till_done()
    assert result["type"] == "create_entry"
    assert loaded_entry.options == _options(access={hass_read_only_user.id: "read"}, balance_sensors=["2"], due_warning_days=3)
    assert not [c for c in aioclient_mock.mock_calls if c[0] != "GET"]  # nom inchangé : rien écrit
    # rechargée : seuls les capteurs choisis restent
    assert hass.states.get("sensor.livret_d_epargne") is not None
    assert hass.states.get("sensor.compte_courant") is None
    assert hass.states.get("sensor.scheduled_transactions_ending") is None


_SETTINGS = {"users": {"default_access": "read"}, "sensors": {"ending_sensor": True, "balance_sensors": ["1"]}, "due": {"due_warning_days": 7}}


async def test_options_flow_manages_profiles(hass, aioclient_mock, loaded_entry):
    """Menu dès deux profils ; renommer, ajouter ; un nom vidé ne supprime rien ; comptes préfixés par leur profil."""
    accounts = [{**a, "profile_id": 1 if a["id"] == 1 else 2} for a in loaded_entry.runtime_data.data.accounts.values()]
    loaded_entry.runtime_data.data.accounts = {a["id"]: a for a in accounts}
    aioclient_mock.get(f"{API}/profiles", json=[_profile(1, "Default"), _profile(2, "Bruno", 1), _profile(3, "Vide", 2)])
    aioclient_mock.patch(f"{API}/profiles/1", json=_profile(1, "Alice"))
    aioclient_mock.post(f"{API}/profiles", json=_profile(4, "Chloé", 3))
    result = await hass.config_entries.options.async_init(loaded_entry.entry_id)
    assert result["type"] == "menu" and result["menu_options"] == ["settings", "delete_profile"]
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"next_step_id": "settings"})
    assert result["step_id"] == "settings"
    sensors = next(v for k, v in result["data_schema"].schema.items() if k == "sensors").schema.schema
    options = [o for k, v in sensors.items() if k == "balance_sensors" for o in v.config["options"]]
    assert [o["label"] for o in options] == [f"Default · {a['name']}" if a["profile_id"] == 1 else f"Bruno · {a['name']}" for a in accounts]
    result = await hass.config_entries.options.async_configure(
        result["flow_id"], {**_SETTINGS, "profiles": {"Default": "Alice", "Bruno": "Bruno", "new_profile": " Chloé "}}
    )
    await hass.async_block_till_done()
    assert result["type"] == "create_entry"
    writes = [(c[0], str(c[1]), c[2]) for c in aioclient_mock.mock_calls if c[0] != "GET"]
    assert writes == [("PATCH", f"{API}/profiles/1", {"name": "Alice"}), ("POST", f"{API}/profiles", {"name": "Chloé", "position": 3})]


async def test_options_flow_shows_the_api_refusal(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/profiles", json=[_profile(1, "Default"), _profile(2, "Bruno", 1)])
    aioclient_mock.patch(f"{API}/profiles/2", status=409, json={"detail": "Le profil « Default » existe déjà"})
    result = await hass.config_entries.options.async_init(loaded_entry.entry_id)
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"next_step_id": "settings"})
    result = await hass.config_entries.options.async_configure(result["flow_id"], {**_SETTINGS, "profiles": {"Default": "Default", "Bruno": "Default"}})
    assert result["type"] == "form" and result["errors"] == {"base": "profiles_failed"}
    assert "existe déjà" in result["description_placeholders"]["error"]


async def _to_delete_step(hass, aioclient_mock, loaded_entry):
    accounts = [{**a, "profile_id": 1 if a["id"] == 1 else 2} for a in loaded_entry.runtime_data.data.accounts.values()]
    loaded_entry.runtime_data.data.accounts = {a["id"]: a for a in accounts}
    marie = {**_profile(2, "Bruno", 1), "accounts": 1, "transactions": 42}
    aioclient_mock.get(f"{API}/profiles", json=[_profile(1, "Default"), marie])
    result = await hass.config_entries.options.async_init(loaded_entry.entry_id)
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"next_step_id": "delete_profile"})
    assert result["step_id"] == "delete_profile"
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"profile_id": "2"})
    assert result["step_id"] == "delete_confirm"
    assert result["description_placeholders"]["name"] == "Bruno" and result["description_placeholders"]["transactions"] == "42"
    return result


async def test_options_flow_deletes_a_profile_after_two_confirmations(hass, aioclient_mock, loaded_entry):
    hass.config_entries.async_update_entry(loaded_entry, options={**loaded_entry.options, "balance_sensors": ["1", "2"]})
    aioclient_mock.delete(f"{API}/profiles/2?with_data=true", status=204)
    result = await _to_delete_step(hass, aioclient_mock, loaded_entry)
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"confirm": True})
    assert result["step_id"] == "delete_confirm_again"
    assert not [c for c in aioclient_mock.mock_calls if c[0] == "DELETE"]  # rien avant la seconde confirmation
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"confirm": True})
    await hass.async_block_till_done()
    assert result["type"] == "abort" and result["reason"] == "profile_deleted"
    assert [(c[0], str(c[1])) for c in aioclient_mock.mock_calls if c[0] == "DELETE"] == [("DELETE", f"{API}/profiles/2?with_data=true")]
    assert loaded_entry.options["balance_sensors"] == ["1"]  # capteur du compte supprimé retiré


async def test_options_flow_profile_deletion_can_be_cancelled_twice(hass, aioclient_mock, loaded_entry):
    result = await _to_delete_step(hass, aioclient_mock, loaded_entry)
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"confirm": False})
    assert result["type"] == "abort" and result["reason"] == "delete_cancelled"
    result = await _to_delete_step(hass, aioclient_mock, loaded_entry)
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"confirm": True})
    result = await hass.config_entries.options.async_configure(result["flow_id"], {"confirm": False})
    assert result["type"] == "abort" and result["reason"] == "delete_cancelled"
    assert not [c for c in aioclient_mock.mock_calls if c[0] == "DELETE"]


async def test_options_flow_explains_an_api_too_old_for_profiles(hass, aioclient_mock, loaded_entry):
    """Intégration mise à jour sans l'API : message explicite, les autres réglages restent enregistrables."""
    aioclient_mock.get(f"{API}/profiles", status=404, json={"detail": "Not Found"})  # health : 0.6.0 (conftest)
    result = await hass.config_entries.options.async_init(loaded_entry.entry_id)
    assert "profiles" not in [str(k) for k in result["data_schema"].schema]
    assert result["errors"] == {"base": "api_too_old"}
    assert result["description_placeholders"] == {"version": "0.6.0", "minimum": "0.16.0"}
    result = await hass.config_entries.options.async_configure(
        result["flow_id"],
        {"users": {"default_access": "read"}, "sensors": {"ending_sensor": True, "balance_sensors": []}, "due": {"due_warning_days": 4}},
    )
    assert result["type"] == "create_entry" and loaded_entry.options["due_warning_days"] == 4


async def test_profile_services_and_filters(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/profiles", json=[_profile(1, "Default")])
    assert (await _call(hass, "list_profiles", {}, return_response=True))["items"][0]["name"] == "Default"
    aioclient_mock.post(f"{API}/profiles", json=_profile(2, "Bruno"))
    await _call(hass, "create_profile", {"name": "Bruno"})
    assert _last(aioclient_mock)[2] == {"name": "Bruno"}
    aioclient_mock.post(f"{API}/accounts", json={"id": 9})
    await _call(hass, "create_account", {"name": "Livret", "profile_id": "2"})
    assert _last(aioclient_mock)[2]["profile_id"] == 2
    aioclient_mock.get(f"{API}/categories?profile_id=2", json=[])
    await _call(hass, "list_categories", {"profile_id": 2}, return_response=True)
    assert str(_last(aioclient_mock)[1]).endswith("categories?profile_id=2")
    aioclient_mock.delete(f"{API}/profiles/2", status=204)
    await _call(hass, "delete_profile", {"profile_id": 2})
    assert _last(aioclient_mock)[:2] == ("DELETE", f"{API}/profiles/2")


async def test_period_services(hass, aioclient_mock, loaded_entry):
    aioclient_mock.get(f"{API}/periods", json=[{"profile_id": 1, "start_day": 1}])
    assert (await _call(hass, "list_periods", {}, return_response=True))["items"][0]["start_day"] == 1
    aioclient_mock.patch(f"{API}/periods/settings", json={"profile_id": 1})
    await _call(hass, "update_period_settings", {"start_day": "25", "previous_month": True})
    assert _last(aioclient_mock) == ("PATCH", f"{API}/periods/settings", {"start_day": 25, "previous_month": True})
    aioclient_mock.put(f"{API}/periods/starts/2027-01", json={"profile_id": 1})
    await _call(hass, "set_period_start", {"profile_id": 1, "month": "2027-01", "start": "2026-12-18"})
    assert _last(aioclient_mock) == ("PUT", f"{API}/periods/starts/2027-01", {"profile_id": 1, "start": "2026-12-18"})
    await _call(hass, "set_period_start", {"month": "2027-01"})  # sans date : retour à la règle
    assert _last(aioclient_mock)[2] == {"start": None}
    for bad in ({"start_day": 0}, {"start_day": 32}):
        with pytest.raises(Exception):
            await _call(hass, "update_period_settings", bad)


async def test_create_transaction_and_schedule_pass_due_fields(hass, aioclient_mock, loaded_entry):
    aioclient_mock.patch(f"{API}/transactions/5", json={"id": 5})
    await _call(hass, "update_transaction", {"transaction_id": 5, "due_date": None})
    assert _last(aioclient_mock)[2] == {"due_date": None}
    await _call(hass, "update_transaction", {"transaction_id": 5, "due_date": "2026-11-20"})
    assert _last(aioclient_mock)[2] == {"due_date": "2026-11-20"}
    aioclient_mock.patch(f"{API}/schedules/4", json={"id": 4})
    await _call(hass, "update_schedule", {"schedule_id": 4, "due_days": "0"})
    assert _last(aioclient_mock)[2] == {"due_days": 0}
    with pytest.raises(Exception):
        await _call(hass, "update_schedule", {"schedule_id": 4, "due_days": -1})


async def test_list_due_transactions_flags_overdue_and_soon(hass, aioclient_mock, loaded_entry, freezer):
    freezer.move_to("2026-11-06 12:00:00")
    hass.config_entries.async_update_entry(loaded_entry, options={**loaded_entry.options, "due_warning_days": 5})
    tx = {"account_id": 1, "state": 0, "amount": "-10.00", "date": "2026-10-01"}
    aioclient_mock.get(
        f"{API}/transactions",
        json={"total": 3, "items": [
            {**tx, "id": 3, "due_date": "2026-11-11"},
            {**tx, "id": 1, "due_date": "2026-11-05"},
            {**tx, "id": 2, "due_date": "2026-11-06"},
        ]},
    )
    result = await _call(hass, "list_due_transactions", {"account_id": 1}, return_response=True)
    assert result["today"] == "2026-11-06" and result["warning_days"] == 5
    assert [(t["id"], t["status"]) for t in result["items"]] == [(1, "overdue"), (2, "soon"), (3, "soon")]
    method, url, _body = _last(aioclient_mock)
    assert method == "GET" and url.startswith(f"{API}/transactions?")
    assert "state=0" in url and "due_before=2026-11-11" in url and "account_id=1" in url


async def test_list_due_transactions_default_window_and_access(hass, aioclient_mock, loaded_entry, hass_read_only_user, freezer):
    from homeassistant.exceptions import Unauthorized

    freezer.move_to("2026-11-06 12:00:00")
    aioclient_mock.get(f"{API}/transactions", json={"total": 0, "items": []})
    result = await _call(hass, "list_due_transactions", {}, return_response=True)
    assert result == {"today": "2026-11-06", "warning_days": 7, "items": []}
    assert "due_before=2026-11-13" in _last(aioclient_mock)[1]
    hass.config_entries.async_update_entry(loaded_entry, options=_options(access={hass_read_only_user.id: "none"}))
    with pytest.raises(Unauthorized):
        await _as_user(hass, hass_read_only_user, "list_due_transactions", {}, return_response=True)


async def test_adjust_balance_body(hass, aioclient_mock, loaded_entry):
    aioclient_mock.post(f"{API}/accounts/1/adjust-balance", json={"difference": "-7.50", "transaction": {"id": 4}})

    result = await _call(
        hass, "adjust_balance", {"account_id": 1, "balance": "32,50", "date": "2026-12-10", "basis": "pointed"}, return_response=True
    )

    assert result["difference"] == "-7.50"
    method, url, body = _last(aioclient_mock)
    assert (method, url) == ("POST", f"{API}/accounts/1/adjust-balance")
    assert body == {"balance": "32,50", "date": "2026-12-10", "basis": "pointed"}


async def test_bank_import_services(hass, aioclient_mock, loaded_entry):
    """Statement import (decision 030): preview (no sensor refresh), import with choices, undo, settings."""
    aioclient_mock.post(f"{API}/import/bank/preview", json={"items": [], "counts": {"total": 0}})
    aioclient_mock.post(f"{API}/import/bank", json={"id": 7, "created": 1})
    aioclient_mock.delete(f"{API}/import/batches/7", json={"deleted": 1, "restored": 0})
    aioclient_mock.patch(f"{API}/import/settings", json={"match_days": 10})
    aioclient_mock.get(f"{API}/import/settings", json={"match_days": 10})
    aioclient_mock.get(f"{API}/import/batches?account_id=1", json=[{"id": 7}])
    file = {"account_id": "1", "content_base64": "RGF0ZQ==", "filename": "releve.csv", "csv": {"delimiter": ";"}, "match_days": "10"}

    before = aioclient_mock.call_count
    preview = await _call(hass, "preview_bank_import", file, return_response=True)
    assert preview["counts"] == {"total": 0}
    assert aioclient_mock.call_count == before + 1  # aperçu : aucun rafraîchissement des capteurs derrière
    method, url, body = aioclient_mock.mock_calls[-1][:3]
    assert (method, str(url)) == ("POST", f"{API}/import/bank/preview")
    assert body == {"account_id": 1, "content_base64": "RGF0ZQ==", "filename": "releve.csv", "csv": {"delimiter": ";"}, "match_days": 10}

    decisions = [{"index": "0", "action": "create", "payee_name": "Boulangerie", "category_id": None}, {"index": 2, "action": "skip"}]
    result = await _call(hass, "import_bank_statement", {**file, "decisions": decisions, "state": 1}, return_response=True)
    assert result == {"id": 7, "created": 1}
    method, url, body = _last(aioclient_mock)
    assert (method, url) == ("POST", f"{API}/import/bank")
    assert body["decisions"] == [{"index": 0, "action": "create", "payee_name": "Boulangerie", "category_id": None}, {"index": 2, "action": "skip"}]

    with pytest.raises(Exception):
        await _call(hass, "import_bank_statement", {**file, "decisions": [{"index": 0, "action": "merge"}]})

    assert await _call(hass, "delete_import_batch", {"batch_id": 7}, return_response=True) == {"deleted": 1, "restored": 0}
    assert _last(aioclient_mock)[:2] == ("DELETE", f"{API}/import/batches/7")
    await _call(hass, "update_import_settings", {"match_days": 10})
    assert _last(aioclient_mock) == ("PATCH", f"{API}/import/settings", {"match_days": 10})
    assert await _call(hass, "get_import_settings", {}, return_response=True) == {"match_days": 10}
    assert await _call(hass, "list_import_batches", {"account_id": 1}, return_response=True) == {"items": [{"id": 7}]}
