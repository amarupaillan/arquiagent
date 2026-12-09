from model_worker import PACKAGE_NAME


def test_package_name() -> None:
    assert PACKAGE_NAME == "model_worker"
