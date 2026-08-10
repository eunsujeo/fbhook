// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice 배치 sweep 실측용 최소 구현. 98-batch-sweep.md 의 "최소 통제" 를 그대로 반영한다.
///  - 목적지(옴니버스)는 배포 시 고정 — 호출자가 임의 주소를 넘길 수 없다.
///  - 토큰도 배포 시 고정 — allowlist 한 자산만.
///  - 호출자는 지정 운영자 한 곳만.
///  - 한 건이 실패해도 revert 하지 않고 skip + 이벤트로 남긴다.
contract BatchSweeper {
    address public immutable token;
    address public immutable destination;
    address public immutable operator;

    event SweepLeg(address indexed from, uint256 requested, bool ok);
    event SweepDone(uint256 legs, uint256 succeeded);

    error NotOperator();
    error LengthMismatch();

    constructor(address _token, address _destination, address _operator) {
        token = _token;
        destination = _destination;
        operator = _operator;
    }

    function batchSweep(address[] calldata owners, uint256[] calldata amounts) external {
        if (msg.sender != operator) revert NotOperator();
        if (owners.length != amounts.length) revert LengthMismatch();

        uint256 succeeded;
        for (uint256 i = 0; i < owners.length; i++) {
            // transferFrom(owner, destination, amount) — 실패해도 전체를 죽이지 않는다.
            (bool callOk, bytes memory ret) = token.call(
                abi.encodeWithSelector(0x23b872dd, owners[i], destination, amounts[i])
            );
            bool ok = callOk && (ret.length == 0 || abi.decode(ret, (bool)));
            if (ok) succeeded++;
            emit SweepLeg(owners[i], amounts[i], ok);
        }
        emit SweepDone(owners.length, succeeded);
    }
}
