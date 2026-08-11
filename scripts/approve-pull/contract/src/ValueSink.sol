// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.24;

/// @notice value 를 실은 CONTRACT_CALL 이 networkRecords 에 어떻게 찍히는지 보려고 만든 최소 컨트랙트.
///  BatchSweeper 는 payable 이 아니라 value 를 실을 수 없어서 따로 둔다.
contract ValueSink {
    event Ping(address indexed from, uint256 value);

    function ping() external payable {
        emit Ping(msg.sender, msg.value);
    }
}
