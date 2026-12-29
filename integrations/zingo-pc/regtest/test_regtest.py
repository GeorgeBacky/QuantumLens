"""Verify the exact block history accepted for each disposable signing run."""
import unittest
from unittest.mock import patch

import regtest


class FinalHistory(unittest.TestCase):
    def setUp(self):
        self.payments = ["1" * 64, "2" * 64]
        self.request = {"37a5165b": [], "42e13092": self.payments}
        self.blocks = {19032: {}, 19132: {111: self.payments[:1], 112: self.payments[1:]}}
        self.tips = {19032: 110, 19132: 112}
        self.details = {
            "in_active_chain": True, "vin": [], "vout": [], "vjoinsplit": [],
            "vShieldedSpend": [], "vShieldedOutput": [], "orchard": {"actions": []},
            "ironwood": {"actions": [{}, {}], "valueBalanceZat": 2000},
        }

    def verify(self, request, recommended=True, hello=False):
        def block(port, method, params):
            height, level = params
            if level == 2:
                payment = {**self.details, "txid": self.payments[int(height) - 111]}
                return {"tx": [{}, payment]}
            self.assertEqual((method, level), ("getblock", 1))
            return {"tx": ["0" * 64, *self.blocks[port].get(int(height), [])]}

        def tip(port):
            return {"blocks": self.tips[port], "bestblockhash": "a" * 64}

        with patch.object(regtest, "endpoints"), patch.object(regtest, "checked", tip), \
                patch.object(regtest, "rpc", block):
            return regtest.signed_tips(request, recommended=recommended, hello=hello)

    def test_device_confirmation_mines_exactly_one_payment(self):
        self.tips[19132] = 111
        single = {"37a5165b": [], "42e13092": self.payments[:1]}
        self.assertEqual(self.verify(single, hello=True)["42e13092"]["confirmed"], 1)
        with self.assertRaises(ValueError):
            self.verify(single)
        with self.assertRaises(ValueError):
            self.verify(self.request, hello=True)
        with self.assertRaises(ValueError):
            self.verify(single, recommended=False, hello=True)

    def test_require_the_two_approved_transactions_in_order_and_an_untouched_inactive_chain(self):
        self.assertEqual(self.verify(self.request), {
            "37a5165b": {"tip": 110, "confirmed": 0, "peers": 0, "pending": 0},
            "42e13092": {"tip": 112, "confirmed": 2, "peers": 0, "pending": 0},
        })
        with self.assertRaises(ValueError):
            self.verify(self.request, recommended=False)
        for invalid in [self.payments[::-1], self.payments[:1], [self.payments[0]] * 2,
                        self.payments + ["3" * 64], ["3" * 64, "malformed"]]:
            with self.subTest(count=len(invalid)), self.assertRaises(ValueError):
                self.verify({**self.request, "42e13092": invalid})

    def test_reject_unexpected_activity_on_either_network(self):
        for port, height in [(19032, 1), (19132, 110), (19132, 112)]:
            with self.subTest(port=port, height=height):
                self.blocks[port].setdefault(height, []).append("f" * 64)
                with self.assertRaises(ValueError):
                    self.verify(self.request)
                self.blocks[port][height].pop()
        self.tips[19032] = 111
        with self.assertRaises(ValueError):
            self.verify(self.request)

    def test_reject_public_outputs_or_inconsistent_fees_on_the_mined_alternative(self):
        for change in [{"vout": [{}]}, {"vin": [{}]}, {"orchard": {"actions": [{}]}},
                       {"in_active_chain": False},
                       {"ironwood": {"actions": [{}, {}], "valueBalanceZat": 3000}}]:
            with self.subTest(field=next(iter(change))), patch.dict(self.details, change):
                with self.assertRaises(ValueError):
                    self.verify(self.request)

    def test_the_original_four_per_network_run_remains_separate(self):
        expected = {}
        for port, branch in regtest.BRANCHES.items():
            values = [str(n) * 64 for n in range(1, 5)]
            self.tips[port] = 114
            self.blocks[port] = {111 + i: [txid] for i, txid in enumerate(values)}
            expected[branch] = values
        self.assertEqual(self.verify(expected, recommended=False)["42e13092"]["confirmed"], 4)
        with self.assertRaises(ValueError):
            self.verify(expected)
