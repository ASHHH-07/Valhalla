import json
import unittest
from unittest.mock import patch
from tools import setup


class Provision(unittest.TestCase):
    def test_only_sends_after_prompt(self):
        with patch.object(setup.serial, "Serial") as port, patch.object(
                setup, "getpass", return_value=""), patch("builtins.input"), patch("builtins.print"):
            board = port.return_value.__enter__.return_value
            board.readline.side_effect = [b"boot", b"Valhalla needs USB setup",
                                          b"Valhalla needs USB setup", b"Valhalla configured"]
            setup.provision("test")
            board.write.assert_called_once()
            secrets = json.loads(board.write.call_args.args[0])
            self.assertEqual(set(secrets), {"wifi", "admin", "invite"})
            self.assertEqual(len(set(secrets.values())), 3)
            self.assertTrue(all(16 <= len(s) <= 63 for s in secrets.values()))
