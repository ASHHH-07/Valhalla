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
            self.assertEqual(set(secrets), {"admin", "invite"})
            self.assertRegex(secrets["invite"], r"^[1-9][0-9]{5}$")
            self.assertTrue(16 <= len(secrets["admin"]) <= 63)
